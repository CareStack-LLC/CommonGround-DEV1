'use client';

import { Phone, Video, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';

interface KidContactCardProps {
  contact: {
    contact_id: string;
    display_name: string;
    contact_type: string;
    relationship?: string;
    can_video_call: boolean;
    can_voice_call: boolean;
  };
  onCall: () => void;
  onVideo: () => void;
  /** Custom nickname override (child's local customization) */
  overrideNickname?: string;
  /** Custom photo data URL override (child's local customization) */
  overridePhotoUrl?: string;
  /** Callback when the avatar is clicked to edit the contact */
  onEdit?: () => void;
  className?: string;
}

export function KidContactCard({
  contact,
  onCall,
  onVideo,
  overrideNickname,
  overridePhotoUrl,
  onEdit,
  className,
}: KidContactCardProps) {
  const displayName = overrideNickname || contact.display_name;
  const hasCustomName = overrideNickname && overrideNickname !== contact.display_name;
  const initial = displayName.trim().charAt(0).toUpperCase() || '?';

  const avatarContent = overridePhotoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={overridePhotoUrl} alt={displayName} className="w-full h-full object-cover" />
  ) : (
    <span
      className="text-2xl font-bold text-white"
      style={{ fontFamily: 'var(--portal-font-heading)' }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );

  return (
    <div
      className={cn(
        'bg-kid-card rounded-kid p-4 border border-kid-line',
        'flex items-center gap-4',
        className
      )}
    >
      {/* Contact photo or initial — optionally editable */}
      <div className="flex-shrink-0">
        {onEdit ? (
          <button
            onClick={onEdit}
            className="relative group kid-target rounded-full !p-0"
            aria-label={`Edit ${displayName}`}
          >
            <div className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center overflow-hidden">
              {avatarContent}
            </div>
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-kid-card border border-kid-line flex items-center justify-center">
              <Pencil className="w-4 h-4 text-kid-go" aria-hidden="true" />
            </span>
          </button>
        ) : (
          <div className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center overflow-hidden">
            {avatarContent}
          </div>
        )}
      </div>

      {/* Name and relationship */}
      <div className="flex-1 min-w-0">
        <h3
          className="text-xl font-bold text-kid-ink truncate"
          style={{ fontFamily: 'var(--portal-font-heading)' }}
        >
          {displayName}
        </h3>
        {contact.relationship && (
          <p
            className="text-base text-kid-muted font-semibold capitalize truncate"
            style={{ fontFamily: 'var(--portal-font-body)' }}
          >
            {contact.relationship.replace('_', ' ')}
          </p>
        )}
        {hasCustomName && (
          <p
            className="text-base mt-0.5 text-kid-go flex items-center gap-1"
            style={{ fontFamily: 'var(--portal-font-body)' }}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Your name for them
          </p>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex gap-2 flex-shrink-0">
        <button
          onClick={onCall}
          disabled={!contact.can_voice_call}
          className={cn(
            'kid-target rounded-full !p-0 flex items-center justify-center transition-colors',
            contact.can_voice_call
              ? 'bg-kid-go hover:bg-kid-go-hover'
              : 'bg-kid-wash border border-kid-line cursor-not-allowed'
          )}
          aria-label={`Call ${displayName}`}
          title={contact.can_voice_call ? `Call ${displayName}` : 'Voice calls are off for now'}
        >
          <Phone
            className={cn('w-7 h-7', contact.can_voice_call ? 'text-white' : 'text-kid-muted')}
            aria-hidden="true"
          />
        </button>

        <button
          onClick={onVideo}
          disabled={!contact.can_video_call}
          className={cn(
            'kid-target rounded-full !p-0 flex items-center justify-center transition-colors',
            contact.can_video_call
              ? 'bg-kid-info hover:opacity-90'
              : 'bg-kid-wash border border-kid-line cursor-not-allowed'
          )}
          aria-label={`Video call ${displayName}`}
          title={contact.can_video_call ? `Video call ${displayName}` : 'Video calls are off for now'}
        >
          <Video
            className={cn('w-7 h-7', contact.can_video_call ? 'text-white' : 'text-kid-muted')}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}
