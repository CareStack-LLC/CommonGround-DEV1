'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ARIAMascot } from '@/components/kidcoms/aria-mascot';
import { KidContactCard } from '@/components/kidcoms/kid-contact-card';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidComsLogo } from '@/components/kidcoms/kidcoms-logo';
import { circleCallsAPI, circleAPI } from '@/lib/api';
import { Users, Clock, AlertCircle, Timer } from 'lucide-react';
import { hasSession } from '@/lib/participant-session';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

interface CircleContact {
  id: string;
  contact_name: string;
  relationship: string;
  contact_type: string;
  profile_picture?: string;
  permissions: {
    can_video_call: boolean;
    can_voice_call: boolean;
    allowed_days?: string[];
    allowed_start_time?: string;
    allowed_end_time?: string;
    max_call_duration_minutes?: number;
    require_parent_present?: boolean;
  };
  is_available_now: boolean;
  availability_message?: string;
}

export default function CircleContactsPage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isStartingCall, setIsStartingCall] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function validateAndLoadUser() {
      try {
        const signedIn = hasSession('child');
        const userStr = localStorage.getItem('child_user');

        if (!signedIn || !userStr) {
          router.push('/my-circle/child');
          return;
        }

        const user = JSON.parse(userStr) as ChildUserData;

        if (!user.familyFileId) {
          console.error('Missing family file ID');
          localStorage.clear();
          router.push('/my-circle/child');
          return;
        }

        setUserData(user);

        // Load circle contacts for this child
        await loadCircleContacts(user.familyFileId, user.childId);
      } catch (error) {
        console.error('Failed to load user:', error);
        setError("We couldn't open your people just now.");
        setIsLoading(false);
      }
    }

    async function loadCircleContacts(familyFileId: string, childId: string) {
      try {
        const response = await circleAPI.list(familyFileId, { childId });
        // The list API's contact shape is wider than this page's view of it.
        setContacts(response.items as unknown as CircleContact[]);
        setIsLoading(false);
      } catch (err) {
        console.error('Failed to load circle contacts:', err);
        setError("We couldn't open your people just now.");
        setIsLoading(false);
      }
    }

    validateAndLoadUser();
  }, [router]);

  async function handleCallContact(contact: CircleContact, callType: 'video' | 'audio') {
    if (isStartingCall || !userData) return;

    // Check if calls are allowed
    if (callType === 'video' && !contact.permissions.can_video_call) {
      alert("Video calls with this person are off for now.");
      return;
    }
    if (callType === 'audio' && !contact.permissions.can_voice_call) {
      alert("Voice calls with this person are off for now.");
      return;
    }

    // Check availability
    if (!contact.is_available_now) {
      alert(contact.availability_message || "This person can't talk right now. Try again later.");
      return;
    }

    setIsStartingCall(true);
    try {
      // Initiate circle call (bidirectional)
      const response = await circleCallsAPI.initiateCall({
        circle_contact_id: contact.id,
        child_id: userData.childId,
        call_type: callType,
      }, 'child');

      // Store session data for call screen
      localStorage.setItem(
        'circle_call_session',
        JSON.stringify({
          sessionId: response.session_id,
          roomUrl: response.room_url,
          token: response.token,
          callType: response.call_type,
          status: response.status,
          contactName: contact.contact_name,
          childName: userData.childName,
        })
      );

      // Navigate to circle call screen
      router.push(`/my-circle/child/circle-call/${response.session_id}`);
    } catch (error) {
      console.error('Failed to start call:', error);
      alert(`We couldn't reach ${contact.contact_name} right now. Try again in a little while.`);

      setIsStartingCall(false);
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center">
        <div className="text-center">
          <ARIAMascot state="loading" greeting="Getting your people..." />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center p-6">
        <div role="alert" className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center">
          <AlertCircle className="h-16 w-16 text-kid-warm mx-auto mb-4" aria-hidden="true" />
          <h2
            className="!text-2xl font-bold text-kid-ink mb-2"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            Something went wrong
          </h2>
          <p className="text-lg text-kid-muted mb-6">{error}</p>
          <button
            onClick={() => router.push('/my-circle/child/dashboard')}
            className="kid-target rounded-kid bg-kid-go hover:bg-kid-go-hover text-white text-lg font-bold transition-colors"
          >
            Go back
          </button>
        </div>
      </div>
    );
  }

  const header = (
    <header className="bg-kid-cream border-b border-kid-line">
      <div className="max-w-2xl mx-auto px-6 py-5">
        <KidComsLogo size="sm" className="mb-3" />
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-kid-go-wash flex items-center justify-center">
            <Users className="w-8 h-8 text-kid-go" aria-hidden="true" />
          </div>
          <div>
            <h1
              className="!text-3xl font-bold text-kid-ink"
              style={{ fontFamily: 'var(--portal-font-heading)' }}
            >
              My Circle
            </h1>
            <p className="text-base text-kid-muted">
              {contacts.length === 0
                ? 'Call your family and friends'
                : `${contacts.length} ${contacts.length === 1 ? 'person' : 'people'} you can call`}
            </p>
          </div>
        </div>
      </div>
    </header>
  );

  if (contacts.length === 0) {
    return (
      <div className="min-h-screen bg-kid-cream pb-24">
        {header}

        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center px-6">
            <ARIAMascot state="idle" greeting="No one here yet" />
            <p className="mt-4 text-lg text-kid-muted max-w-sm mx-auto">
              Ask a grown-up to add the people you want to call.
            </p>
          </div>
        </div>

        <KidBottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 bg-kid-cream text-kid-ink">
      {header}

      <main className="max-w-2xl mx-auto px-6 py-6">
        <div className="space-y-4">
          {contacts.map((contact) => (
            <div key={contact.id}>
              {/* Availability note */}
              {!contact.is_available_now && contact.availability_message && (
                <div className="mb-2 flex items-center gap-2 text-base text-kid-ink bg-kid-wash border border-kid-line px-3 py-2 rounded-2xl">
                  <Clock className="h-5 w-5 text-kid-warm" aria-hidden="true" />
                  <span>{contact.availability_message}</span>
                </div>
              )}

              <KidContactCard
                contact={{
                  contact_id: contact.id,
                  display_name: contact.contact_name,
                  contact_type: contact.relationship,
                  relationship: contact.relationship,
                  can_video_call: contact.permissions.can_video_call && contact.is_available_now,
                  can_voice_call: contact.permissions.can_voice_call && contact.is_available_now,
                }}
                onCall={() => handleCallContact(contact, 'audio')}
                onVideo={() => handleCallContact(contact, 'video')}
              />

              {/* Call length limit */}
              {contact.permissions.max_call_duration_minutes && (
                <div className="mt-2 text-base text-kid-muted px-4 flex items-center gap-1.5">
                  <Timer className="h-4 w-4" aria-hidden="true" />
                  Calls can last up to {contact.permissions.max_call_duration_minutes} minutes
                </div>
              )}
            </div>
          ))}
        </div>
      </main>

      <KidBottomNav />

      {/* Overlay while a call starts */}
      {isStartingCall && (
        <div className="fixed inset-0 bg-kid-cream flex items-center justify-center z-50" role="status">
          <div className="text-center">
            <ARIAMascot state="loading" greeting="Starting your call..." />
          </div>
        </div>
      )}
    </div>
  );
}
