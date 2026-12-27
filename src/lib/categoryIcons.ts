import {
  Box,
  Monitor,
  Car,
  Sofa,
  Hammer,
  Trophy,
  BookOpen,
  Shirt,
  Hotel,
  DoorOpen,
  Building2,
  Home,
  Store,
  Package,
  Briefcase,
  Camera,
  Music,
  Bike,
  Gamepad2,
  Laptop,
  Smartphone,
  Watch,
  Utensils,
  Tent,
  Wrench,
  Dumbbell,
  Baby,
  Heart,
  Gem,
  Palette,
  Speaker,
  Trees,
  PartyPopper,
  LayoutGrid,
  type LucideIcon,
} from 'lucide-react';

export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  Box,
  Monitor,
  Car,
  Sofa,
  Hammer,
  Trophy,
  BookOpen,
  Shirt,
  Hotel,
  DoorOpen,
  Building2,
  Home,
  Store,
  Package,
  Briefcase,
  Camera,
  Music,
  Bike,
  Gamepad2,
  Laptop,
  Smartphone,
  Watch,
  Utensils,
  Tent,
  Wrench,
  Dumbbell,
  Baby,
  Heart,
  Gem,
  Palette,
  Speaker,
  Trees,
  PartyPopper,
  LayoutGrid,
};

export const CATEGORY_ICON_NAMES = Object.keys(CATEGORY_ICON_MAP).filter((k) => k !== 'LayoutGrid');

export function getCategoryIcon(iconName?: string | null): LucideIcon {
  if (!iconName) return Box;
  return CATEGORY_ICON_MAP[iconName] || Box;
}

export function slugifyCategory(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

