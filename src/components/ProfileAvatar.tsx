import React, { useState } from 'react';
import { FamilyProfile } from '../types/finance';
import { ACCENT_THEMES } from '../utils/themeEngine';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-16 w-16 text-lg',
};

function getInitials(name: string): string {
  const cleaned = name.replace(/\(.*?\)/g, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export type ProfileAvatarData =
  | FamilyProfile
  | {
      nombre: string;
      colorTag?: string;
      temaColor?: FamilyProfile['temaColor'];
      fotoPerfil?: string;
    };

interface ProfileAvatarProps {
  profile?: ProfileAvatarData | null;
  size?: AvatarSize;
  className?: string;
}

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  profile,
  size = 'sm',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = getInitials(profile?.nombre ?? 'KUX');
  const swatchColor =
    profile?.colorTag ||
    (profile?.temaColor ? ACCENT_THEMES[profile.temaColor]?.swatchHex : undefined) ||
    '#10B981';

  const showImage = Boolean(profile?.fotoPerfil && !imgFailed);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none ring-1 ring-black/10 dark:ring-white/10 ${SIZE_CLASSES[size]} ${className}`}
      style={
        showImage
          ? undefined
          : {
              backgroundColor: `${swatchColor}22`,
              color: swatchColor,
            }
      }
      title={profile?.nombre}
    >
      {showImage ? (
        <img
          src={profile!.fotoPerfil}
          alt={profile!.nombre}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        initials
      )}
    </span>
  );
};

interface OwnerTagProps {
  profile?: FamilyProfile | null;
  compact?: boolean;
  className?: string;
}

export const OwnerTag: React.FC<OwnerTagProps> = ({
  profile,
  compact = false,
  className = '',
}) => {
  if (!profile) return null;
  const shortName = compact ? profile.nombre.split(' ')[0] : profile.nombre;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 ${className}`}
      title={`Titular: ${profile.nombre}`}
    >
      <ProfileAvatar profile={profile} size="xs" />
      <span className="truncate max-w-[110px]">{shortName}</span>
    </span>
  );
};
