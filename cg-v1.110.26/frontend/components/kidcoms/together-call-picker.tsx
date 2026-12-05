'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Video, X } from 'lucide-react';
import { kidcomsAPI } from '@/lib/api';

interface ChildContact {
  contact_id: string;
  display_name: string;
  contact_type: 'parent_a' | 'parent_b' | 'circle';
  relationship?: string;
  can_video_call: boolean;
  can_voice_call: boolean;
}

/** What to open in Theater once the call is joined (a library id only). */
export interface TogetherMedia {
  type: 'video' | 'book';
  id: string;
  title: string;
}

function storedContacts(): ChildContact[] {
  try {
    const raw = localStorage.getItem('child_contacts');
    return raw ? (JSON.parse(raw) as ChildContact[]) : [];
  } catch {
    return [];
  }
}

/**
 * KidSpace "Watch together" / "Read with a grown-up": the child picks who to
 * call, a video call starts, and the call page opens Theater on this title
 * (see `autoPlayMedia` in app/my-circle/child/call/page.tsx).
 */
export function TogetherCallPicker({ media, onClose }: { media: TogetherMedia | null; onClose: () => void }) {
  const router = useRouter();
  const [contacts, setContacts] = useState<ChildContact[]>([]);
  const [isStartingCall, setIsStartingCall] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from storage on the client
    if (media) setContacts(storedContacts());
  }, [media]);

  // Escape closes the picker (the backdrop click does too).
  useEffect(() => {
    if (!media || isStartingCall) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [media, isStartingCall, onClose]);

  const reading = media?.type === 'book';

  async function startCall(contact: ChildContact) {
    if (!media || isStartingCall) return;
    setIsStartingCall(true);
    try {
      const response = await kidcomsAPI.createChildSession({
        contact_type: contact.contact_type,
        contact_id: contact.contact_id,
        session_type: 'video_call',
      });

      localStorage.setItem(
        'child_call_session',
        JSON.stringify({
          sessionId: response.session_id,
          roomUrl: response.room_url,
          token: response.token,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          allowedFeatures: (response as any).allowed_features ?? null,
          participantName: response.participant_name,
          contactName: contact.display_name,
          callType: 'video',
          autoPlayMedia: { type: media.type, id: media.id, title: media.title },
        }),
      );

      router.push(`/my-circle/child/call?session=${response.session_id}`);
    } catch (error) {
      console.error('Failed to start together call:', error);
      alert("We couldn't start the call. Try again in a little while.");
      setIsStartingCall(false);
    }
  }

  return (
    <>
      {media && !isStartingCall && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'var(--portal-overlay)' }}
          onClick={onClose}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="together-picker-title"
            className="w-full max-w-lg rounded-t-kid sm:rounded-kid shadow-md overflow-hidden bg-kid-card border border-kid-line"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 flex items-center justify-between border-b border-kid-line bg-kid-card">
              <div className="min-w-0">
                <h3
                  id="together-picker-title"
                  className="text-xl font-bold mb-1 text-kid-ink"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  {reading ? 'Read together' : 'Watch together'}
                </h3>
                <p className="text-base truncate max-w-[260px] text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  Who do you want to {reading ? 'read' : 'watch'}{' '}
                  <span className="text-kid-info font-bold">{media.title}</span> with?
                </p>
              </div>
              <button
                onClick={onClose}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-wash text-kid-ink hover:bg-kid-line"
                aria-label="Close"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-4 max-h-[60vh] overflow-y-auto space-y-3">
              {contacts.length === 0 ? (
                <div className="text-center py-10 px-6">
                  <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                    There&apos;s nobody in your circle yet. Ask your parent to add someone.
                  </p>
                </div>
              ) : (
                contacts.map((contact) => {
                  const avatarColor = ['bg-kid-go', 'bg-kid-info', 'bg-kid-warm'][contact.display_name.length % 3];
                  return (
                    <button
                      key={contact.contact_id}
                      onClick={() => startCall(contact)}
                      disabled={!contact.can_video_call}
                      className="kid-target w-full flex items-center gap-4 rounded-kid p-4 transition-colors group bg-kid-card border border-kid-line hover:bg-kid-wash disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center ${avatarColor} flex-shrink-0`}>
                        <span className="text-white font-bold text-lg">{contact.display_name.charAt(0).toUpperCase()}</span>
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <h4 className="font-bold text-lg truncate text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                          {contact.display_name}
                        </h4>
                        <p className="text-base capitalize text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                          {contact.relationship?.replace('_', ' ') || 'In your circle'}
                        </p>
                      </div>
                      <div className="w-12 h-12 rounded-full bg-kid-go-wash flex items-center justify-center text-kid-go group-hover:bg-kid-go group-hover:text-white transition-colors">
                        <Video className="w-6 h-6" aria-hidden="true" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-6 border-t border-kid-line bg-kid-card">
              <button
                onClick={onClose}
                className="kid-target w-full py-4 rounded-kid font-bold text-lg transition-colors bg-kid-wash text-kid-ink hover:bg-kid-line"
                style={{ fontFamily: 'var(--font-kid-body)' }}
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {isStartingCall && (
        <div className="fixed inset-0 bg-kid-cream flex items-center justify-center z-[60]" role="status">
          <div className="text-center space-y-6 px-6">
            <div className="w-24 h-24 rounded-full bg-kid-go flex items-center justify-center mx-auto">
              <Video className="w-12 h-12 text-white" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Calling…
              </h2>
              <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {reading ? 'Getting the storybook ready for you both.' : 'Getting the movie ready for you both.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
