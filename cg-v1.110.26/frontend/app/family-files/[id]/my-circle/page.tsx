'use client';

import { useState, useEffect, use, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Users,
  Plus,
  Settings,
  Mail,
  Check,
  X,
  Loader2,
  Phone,
  Video,
  MessageCircle,
  Film,
  Clock,
  Calendar,
  Edit2,
  UserPlus,
  QrCode,
  Copy,
  Link2,
  ArrowLeft,
  Sparkles,
  Heart,
  HeartHandshake,
  User,
  Smile,
  Brain,
  BookOpen,
  Trophy,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { myCircleAPI, familyFilesAPI, circleAPI, circleMessagesAPI, KidComsRoom, CirclePermission, FamilyFileChild, CircleContact, CircleMessageData, getAccessToken } from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { useLimitGate } from '@/hooks/use-feature-gate';
import { TierBadge } from '@/components/tier-badge';
import { UpgradeBanner } from '@/components/upgrade-banner';
import { Lock } from 'lucide-react';
import { DeviceSetupDialog } from '@/components/kidcoms/device-setup-dialog';
import { ConsentPrivacySection } from '@/components/consent/consent-privacy-section';
import { ParentalConsentFlow } from '@/components/consent/parental-consent-flow';
import { isConsentRequiredError, parentalConsentAPI } from '@/components/consent/consent-api';
import Link from 'next/link';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';

interface PageParams {
  params: Promise<{ id: string }>;
}

// Room badges show the room number as text; colour only helps tell rooms apart.
const ROOM_COLORS = [
  'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark',
  'bg-cg-slate-subtle border-cg-slate/30 text-cg-slate-dark',
  'bg-cg-amber-subtle border-cg-amber/30 text-cg-amber-dark',
];

const RELATIONSHIP_ICONS: Record<string, LucideIcon> = {
  grandparent: HeartHandshake,
  aunt: User,
  uncle: User,
  cousin: User,
  family_friend: Smile,
  godparent: Heart,
  step_parent: Heart,
  sibling: User,
  therapist: Brain,
  tutor: BookOpen,
  coach: Trophy,
};

function relationshipIcon(type: string): LucideIcon {
  return RELATIONSHIP_ICONS[type] || Users;
}

const RELATIONSHIP_OPTIONS = [
  { value: 'grandparent', label: 'Grandparent' },
  { value: 'aunt', label: 'Aunt' },
  { value: 'uncle', label: 'Uncle' },
  { value: 'cousin', label: 'Cousin' },
  { value: 'family_friend', label: 'Family friend' },
  { value: 'godparent', label: 'Godparent' },
  { value: 'step_parent', label: 'Stepparent' },
  { value: 'sibling', label: 'Sibling' },
  { value: 'therapist', label: 'Therapist' },
  { value: 'tutor', label: 'Tutor' },
  { value: 'coach', label: 'Coach' },
  { value: 'other', label: 'Other' },
];

export default function MyCircleManagementPage({ params }: PageParams) {
  return (
    <Suspense fallback={
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-32" role="status">
            <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium">Loading your Circle…</p>
          </div>
        </div>
      </ProtectedRoute>
    }>
      <MyCircleContent params={params} />
    </Suspense>
  );
}

function MyCircleContent({ params }: PageParams) {
  const resolvedParams = use(params);
  const familyFileId = resolvedParams.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'messages' ? 'messages' : 'contacts';
  const [activeTab, setActiveTab] = useState<'contacts' | 'messages'>(initialTab);

  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  // Which parent slot the signed-in parent fills (for "your approval").
  const [parentAId, setParentAId] = useState<string | null>(null);
  const [busyContactId, setBusyContactId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<KidComsRoom[]>([]);
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [permissions, setPermissions] = useState<CirclePermission[]>([]);

  // Circle is part of Complete (limit from lib/plans); the family's best plan counts.
  const contactLimitGate = useLimitGate('circle_contacts_limit', contacts.length, { familyFileId });
  const [selectedRoom, setSelectedRoom] = useState<KidComsRoom | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [showDeviceSetup, setShowDeviceSetup] = useState(false);
  const [showChildSetupModal, setShowChildSetupModal] = useState(false);
  const [showEditContactModal, setShowEditContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState<CircleContact | null>(null);
  const [editContactName, setEditContactName] = useState('');
  const [editRelationship, setEditRelationship] = useState('');
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editPhotoPreview, setEditPhotoPreview] = useState<string | null>(null);
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteContactName, setInviteContactName] = useState('');
  const [inviteRelationship, setInviteRelationship] = useState('');
  const [inviteRoomNumber, setInviteRoomNumber] = useState(3);
  // Children the invited contact may reach (default: all).
  const [inviteChildIds, setInviteChildIds] = useState<string[]>([]);
  const [isInviting, setIsInviting] = useState(false);
  const [inviteSuccess, setInviteSuccess] = useState<{ email: string; token: string } | null>(null);

  // Permission editing state
  const [editingPermission, setEditingPermission] = useState<CirclePermission | null>(null);
  const [permissionForm, setPermissionForm] = useState({
    can_video_call: true,
    can_voice_call: true,
    can_chat: false,
    can_theater: true,
    allowed_hours_start: '',
    allowed_hours_end: '',
    allowed_days: [] as string[],
  });
  const [isSavingPermission, setIsSavingPermission] = useState(false);

  // Child setup state
  const [children, setChildren] = useState<FamilyFileChild[]>([]);
  const [selectedChildId, setSelectedChildId] = useState('');
  const [childSetupName, setChildSetupName] = useState('');
  const [childSetupPin, setChildSetupPin] = useState('');
  const [childSetupAvatar, setChildSetupAvatar] = useState('lion');
  const [isSettingUpChild, setIsSettingUpChild] = useState(false);

  // COPPA: which children have verified parental consent. KidSpace setup
  // shows the consent flow first for a child without it (the server refuses
  // child-login setup without consent either way).
  const [consentByChild, setConsentByChild] = useState<Record<string, boolean>>({});
  const [subscriptionMayQualify, setSubscriptionMayQualify] = useState(false);
  const consentFocusChildId = searchParams.get('consent');

  function loadConsent() {
    return parentalConsentAPI.getFamilyStatus(familyFileId)
      .then((res) => {
        const map: Record<string, boolean> = {};
        res.children.forEach((c) => { map[c.child_id] = c.active; });
        setConsentByChild(map);
        setSubscriptionMayQualify(res.subscription_may_qualify);
      })
      .catch(() => setConsentByChild({}));
  }

  // Loads (or quietly refreshes) the page data. State is only set in promise
  // callbacks, so this can run from an effect.
  function loadData() {
    return Promise.all([
      myCircleAPI.getRooms(familyFileId),
      familyFilesAPI.getChildren(familyFileId),
      circleAPI.list(familyFileId),
      myCircleAPI.listPermissions(familyFileId).catch(() => ({ items: [], total: 0 })),
      familyFilesAPI.get(familyFileId).catch(() => null),
    ])
      .then(([roomList, childrenList, contactsList, permissionsList, familyFile]) => {
        setRooms(roomList.items);
        setChildren(childrenList.items);
        setContacts(contactsList.items);
        setPermissions(permissionsList.items);
        if (familyFile) setParentAId(familyFile.parent_a_id);
        // Start the invite form on a free room (3 may already be taken).
        const freeRoom = roomList.items.find((r) => r.room_number >= 3 && !r.is_assigned);
        if (freeRoom) setInviteRoomNumber(freeRoom.room_number);
        // Pre-select first child if available
        if (childrenList.items.length > 0 && !selectedChildId) {
          setSelectedChildId(childrenList.items[0].id);
        }
        // From the guided setup (/kidspace/setup): open the sign-in step for that child.
        if (searchParams.get('setup') === 'login') {
          const wanted = searchParams.get('child');
          if (wanted && childrenList.items.some((c) => c.id === wanted)) setSelectedChildId(wanted);
          setShowChildSetupModal(true);
        }
      })
      .catch((err: unknown) => {
        console.error('Error loading data:', err);
        setError("We couldn't load your Circle. Check your connection and refresh the page.");
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    void loadData();
    void loadConsent();
  }, [familyFileId]);

  // Each new invite starts with every child ticked.
  useEffect(() => {
    if (showInviteModal) setInviteChildIds(children.map((c) => c.id));
  }, [showInviteModal, children]);

  async function handleSendInvite() {
    if (!inviteEmail || !inviteContactName) {
      setError("Enter the contact's name and email address to send an invite.");
      return;
    }

    try {
      setIsInviting(true);
      setError(null);

      const chosenChildren = inviteChildIds.filter((id) => children.some((c) => c.id === id));
      if (children.length > 0 && chosenChildren.length === 0) {
        setError('Choose at least one child this contact can talk to.');
        return;
      }
      const roomTaken = rooms.some((r) => r.room_number === inviteRoomNumber && r.is_assigned);
      const response = await myCircleAPI.inviteCircleUser(familyFileId, {
        email: inviteEmail,
        contact_name: inviteContactName,
        relationship_type: inviteRelationship || undefined,
        // A taken room is never sent; the server picks a free one.
        room_number: roomTaken ? undefined : inviteRoomNumber,
        // Omitted when every child is chosen (the contact is for the family).
        child_ids: chosenChildren.length === children.length ? undefined : chosenChildren,
      });

      setInviteSuccess({
        email: inviteEmail,
        token: response.invite_token,
      });

      // Reload data to show the new pending invite
      await loadData();
    } catch (err) {
      console.error('Error sending invite:', err);
      setError(err instanceof Error && err.message ? err.message : "We couldn't send the invite. Check the email address and try again.");
    } finally {
      setIsInviting(false);
    }
  }

  async function handleUpdatePermission() {
    if (!editingPermission) return;

    try {
      setIsSavingPermission(true);
      setError(null);

      // Map day names to numbers (0=Sunday, 1=Monday, etc.)
      const dayNameToNumber: Record<string, number> = {
        sunday: 0,
        monday: 1,
        tuesday: 2,
        wednesday: 3,
        thursday: 4,
        friday: 5,
        saturday: 6,
      };

      await myCircleAPI.updatePermission(editingPermission.id, {
        can_video_call: permissionForm.can_video_call,
        can_voice_call: permissionForm.can_voice_call,
        can_chat: permissionForm.can_chat,
        can_theater: permissionForm.can_theater,
        // Empty = no restriction; null clears one that was set before.
        allowed_start_time: (permissionForm.allowed_hours_start && permissionForm.allowed_hours_end)
          ? permissionForm.allowed_hours_start : null,
        allowed_end_time: (permissionForm.allowed_hours_start && permissionForm.allowed_hours_end)
          ? permissionForm.allowed_hours_end : null,
        allowed_days:
          permissionForm.allowed_days.length > 0
            ? permissionForm.allowed_days.map((day) => dayNameToNumber[day])
            : null,
      });

      setShowPermissionModal(false);
      setEditingPermission(null);
      await loadData();
    } catch (err) {
      console.error('Error updating permission:', err);
      setError(err instanceof Error && err.message ? err.message : "We couldn't save these permissions. Try again in a moment.");
    } finally {
      setIsSavingPermission(false);
    }
  }

  async function handleSetupChildUser() {
    if (!selectedChildId) {
      setError('Choose which child this account is for.');
      return;
    }

    if (!childSetupName || !childSetupPin) {
      setError('Enter a name and a PIN for your child.');
      return;
    }

    if (childSetupPin.length < 4) {
      setError('Use a PIN of at least 4 digits.');
      return;
    }

    try {
      setIsSettingUpChild(true);
      setError(null);

      await myCircleAPI.setupChildUser({
        child_id: selectedChildId,
        username: childSetupName,
        pin: childSetupPin,
        avatar_id: childSetupAvatar,
      });

      setShowChildSetupModal(false);
      setChildSetupName('');
      setChildSetupPin('');
      setChildSetupAvatar('lion');

      alert('Child account created. Your child can now sign in with their name and PIN.');
    } catch (err) {
      console.error('Error setting up child:', err);
      if (isConsentRequiredError(err)) {
        // Permission was withdrawn or never given: show the consent step again.
        setError(null);
        await loadConsent();
        return;
      }
      setError(err instanceof Error && err.message ? err.message : "We couldn't create the child account. Try again in a moment.");
    } finally {
      setIsSettingUpChild(false);
    }
  }

  function openEditContactModal(contact: CircleContact) {
    setEditingContact(contact);
    setEditContactName(contact.contact_name || '');
    setEditRelationship(contact.relationship_type || '');
    setEditPhotoFile(null);
    setEditPhotoPreview(contact.photo_url || null);
    setShowEditContactModal(true);
  }

  async function handleSaveContactEdit() {
    if (!editingContact || !editContactName.trim()) return;
    setIsSavingContact(true);
    try {
      let photoUrl = editingContact.photo_url;

      // Upload photo if new file selected
      if (editPhotoFile) {
        const formData = new FormData();
        formData.append('file', editPhotoFile);
        const uploadRes = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/v1/circle/${editingContact.id}/photo`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${getAccessToken()}` },
            body: formData,
          }
        );
        if (uploadRes.ok) {
          const uploadData = await uploadRes.json();
          photoUrl = uploadData.photo_url || photoUrl;
        }
      }

      await circleAPI.update(editingContact.id, {
        contact_name: editContactName.trim(),
        relationship_type: editRelationship || undefined,
        photo_url: photoUrl,
      });

      // Refresh contacts
      await loadData();
      setShowEditContactModal(false);
      setEditingContact(null);
    } catch (err: unknown) {
      console.error('Failed to update contact:', err);
      setError(err instanceof Error && err.message ? err.message : "We couldn't save this contact. Try again in a moment.");
    } finally {
      setIsSavingContact(false);
    }
  }

  function openPermissionModal(permission: CirclePermission) {
    setEditingPermission(permission);

    // Map numbers back to day names (0=Sunday, 1=Monday, etc.)
    const numberToDayName: Record<number, string> = {
      0: 'sunday',
      1: 'monday',
      2: 'tuesday',
      3: 'wednesday',
      4: 'thursday',
      5: 'friday',
      6: 'saturday',
    };

    setPermissionForm({
      can_video_call: permission.can_video_call,
      can_voice_call: permission.can_voice_call,
      can_chat: permission.can_chat,
      can_theater: permission.can_theater,
      allowed_hours_start: permission.allowed_start_time || '',
      allowed_hours_end: permission.allowed_end_time || '',
      allowed_days: permission.allowed_days
        ? permission.allowed_days.map((num) => numberToDayName[num])
        : [],
    });
    setShowPermissionModal(true);
  }

  function toggleDay(day: string) {
    setPermissionForm((prev) => ({
      ...prev,
      allowed_days: prev.allowed_days.includes(day)
        ? prev.allowed_days.filter((d) => d !== day)
        : [...prev.allowed_days, day],
    }));
  }

  /** Did the signed-in parent approve this contact? */
  function iApproved(contact: CircleContact): boolean {
    if (!user || !parentAId) return false;
    return user.id === parentAId ? !!contact.approved_by_parent_a_at : !!contact.approved_by_parent_b_at;
  }

  async function handleApprove(contact: CircleContact, approved: boolean) {
    setBusyContactId(contact.id);
    setError(null);
    try {
      await circleAPI.approve(contact.id, approved);
      await loadData();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't save your answer. Try again in a moment.");
    } finally {
      setBusyContactId(null);
    }
  }

  async function handleRemove(contact: CircleContact) {
    if (!confirm(`Remove ${contact.contact_name} from your Circle? They won't be able to message or call your children any more.`)) return;
    setBusyContactId(contact.id);
    setError(null);
    try {
      await circleAPI.delete(contact.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't remove this contact. Try again in a moment.");
    } finally {
      setBusyContactId(null);
    }
  }

  function copyInviteLink(token: string) {
    const link = `${window.location.origin}/my-circle/accept-invite?token=${token}`;
    navigator.clipboard.writeText(link);
    alert('Invite link copied.');
  }

  const selectedChild = children.find((c) => c.id === selectedChildId);
  const selectedChildName = selectedChild ? selectedChild.preferred_name || selectedChild.first_name : 'your child';
  const selectedChildNeedsConsent = !!selectedChildId && consentByChild[selectedChildId] !== true;

  const childLoginUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/my-circle/child?family=${familyFileId}`;

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-32" role="status">
            <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium">Loading your Circle…</p>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20">
        <Navigation />
        <PageContainer background="transparent">
          <div className="space-y-8">
            {/* Page Header */}
            <div className="flex items-start gap-4">
              <button
                type="button"
                aria-label="Go back"
                onClick={() => router.back()}
                className="w-11 h-11 rounded-lg hover:bg-muted flex items-center justify-center transition-colors mt-1 flex-shrink-0"
              >
                <ArrowLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-3xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Users className="h-6 w-6 text-cg-sage" aria-hidden="true" />
                  Circle
                </h1>
                <p className="text-muted-foreground font-medium mt-1">Manage trusted contacts who can communicate with your children</p>
              </div>
            </div>

            {error && (
              <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle rounded-2xl p-4">
                <div className="flex items-center gap-3">
                  <X className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
                  <p className="text-cg-error-dark font-medium flex-1">{error}</p>
                  <button
                    type="button"
                    aria-label="Dismiss message"
                    onClick={() => setError(null)}
                    className="w-11 h-11 flex items-center justify-center text-cg-error hover:text-cg-error-dark"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {/* Contact Limit Banner */}
            {!contactLimitGate.isLoading && contactLimitGate.limit === 0 && (
              <UpgradeBanner
                variant="slim"
                feature="circle"
                dismissible
              />
            )}

            {/* Quick Actions */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {contactLimitGate.canAddMore ? (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className="bg-card border border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-6 flex items-center gap-4"
                >
                  <UserPlus className="h-6 w-6 text-cg-sage flex-shrink-0" aria-hidden="true" />
                  <div className="text-left">
                    <h3 className="font-bold text-foreground">Invite a contact</h3>
                    <p className="text-sm text-muted-foreground">
                      {contactLimitGate.limit > 0
                        ? `${contacts.length}/${contactLimitGate.limit} contacts`
                        : 'Add someone to your Circle'}
                    </p>
                  </div>
                </button>
              ) : (
                <Link
                  href="/settings/billing"
                  className="bg-muted border border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-6 flex items-center gap-4"
                >
                  <Lock className="h-6 w-6 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                  <div className="text-left flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-foreground">Invite a contact</h3>
                      {contactLimitGate.limit === 0 && <TierBadge tier="complete" size="sm" />}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {contactLimitGate.limit === 0
                        ? 'Circle is part of Complete. Upgrade to invite grandparents and other trusted adults.'
                        : `You have ${contacts.length} of ${contactLimitGate.limit} Circle contacts. Remove one to invite someone new.`}
                    </p>
                  </div>
                </Link>
              )}

              <button
                type="button"
                onClick={() => setShowChildSetupModal(true)}
                className="bg-card border border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-6 flex items-center gap-4"
              >
                <Users className="h-6 w-6 text-cg-sage flex-shrink-0" aria-hidden="true" />
                <div className="text-left">
                  <h3 className="font-bold text-foreground">Set up a child account</h3>
                  <p className="text-sm text-muted-foreground">A name and PIN for KidSpace</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setShowDeviceSetup(true)}
                className="bg-card border border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-6 flex items-center gap-4"
              >
                <QrCode className="h-6 w-6 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                <div className="text-left">
                  <h3 className="font-bold text-foreground">Set up a child&apos;s device</h3>
                  <p className="text-sm text-muted-foreground">One-time code for their tablet</p>
                </div>
              </button>
            </div>

            <DeviceSetupDialog
              familyFileId={familyFileId}
              open={showDeviceSetup}
              onOpenChange={setShowDeviceSetup}
            />

            {children.length > 0 && (
              <ConsentPrivacySection
                familyFileId={familyFileId}
                childList={children.map((c) => ({ id: c.id, name: c.preferred_name || c.first_name }))}
                focusChildId={consentFocusChildId}
                onChanged={() => void loadConsent()}
              />
            )}

            {/* Tab Switcher */}
            <div className="flex gap-1 bg-muted/50 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setActiveTab('contacts')}
                aria-pressed={activeTab === 'contacts'}
                className={`flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors ${
                  activeTab === 'contacts'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                Contacts
                <span className="text-xs bg-muted px-1.5 py-0.5 rounded-full">{contacts.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('messages')}
                aria-pressed={activeTab === 'messages'}
                className={`flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors ${
                  activeTab === 'messages'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Messages
              </button>
            </div>

            {/* Messages Tab */}
            {activeTab === 'messages' && (
              <MessagesSection
                familyFileId={familyFileId}
                childList={children}
                contacts={contacts}
              />
            )}

            {/* Circle Contacts */}
            {activeTab === 'contacts' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Circle contacts</h2>
                <span className="text-sm text-muted-foreground font-medium">{contacts.length} contact{contacts.length !== 1 ? 's' : ''}</span>
              </div>

              {contacts.length === 0 ? (
                <div className="bg-card border border-border rounded-2xl p-12 text-center">
                  <Users className="h-10 w-10 text-cg-sage mx-auto mb-6" aria-hidden="true" />
                  <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No Circle contacts yet</h3>
                  <p className="text-muted-foreground mb-6">
                    Grandparents and other trusted adults you invite show up here once they accept.
                  </p>
                  {contactLimitGate.canAddMore ? (
                    <Button onClick={() => setShowInviteModal(true)} className="mx-auto">
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      Invite a contact
                    </Button>
                  ) : (
                    <Link
                      href="/settings/billing"
                      className="inline-flex min-h-11 items-center gap-2 mx-auto px-4 py-2 rounded-xl bg-muted text-foreground hover:bg-muted/80 transition-colors"
                    >
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      Upgrade to invite contacts
                      <TierBadge tier="complete" size="sm" />
                    </Link>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {contacts.map((contact) => {
                    const RelationshipIcon = relationshipIcon(contact.relationship_type);

                    // Get room info directly from contact's room_number
                    const contactRoom = contact.room_number
                      ? rooms.find((room) => room.room_number === contact.room_number)
                      : undefined;

                    return (
                      <div
                        key={contact.id}
                        className="bg-card border border-border rounded-2xl p-4 sm:p-6"
                      >
                        <div className="flex flex-wrap items-center gap-4">
                          {/* Avatar with Room Badge */}
                          <div className="relative">
                            <div className="w-12 h-12 rounded-xl bg-cg-sage-subtle flex items-center justify-center" aria-hidden="true">
                              <RelationshipIcon className="h-6 w-6 text-cg-sage-dark" />
                            </div>
                            {contactRoom && (
                              <div aria-hidden="true" className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border flex items-center justify-center text-xs font-bold ${
                                ROOM_COLORS[(contactRoom.room_number - 1) % ROOM_COLORS.length]
                              }`}>
                                {contactRoom.room_number}
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-foreground truncate">{contact.contact_name}</h3>
                            <div className="flex items-center gap-2">
                              <p className="text-sm text-muted-foreground capitalize">
                                {contact.relationship_type.replace('_', ' ')}
                              </p>
                              {contactRoom && (
                                <span className={`text-sm px-1.5 py-0.5 rounded border ${
                                  ROOM_COLORS[(contactRoom.room_number - 1) % ROOM_COLORS.length]
                                }`}>
                                  Room {contactRoom.room_number}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Status & Actions */}
                          <div className="flex items-center gap-2">
                            {/* Approval Status */}
                            <div className={`px-2.5 py-1 rounded-full text-sm font-medium ${
                              contact.can_communicate
                                ? 'bg-cg-sage-subtle text-cg-sage-dark'
                                : contact.is_partially_approved
                                  ? 'bg-cg-amber-subtle text-cg-amber-dark'
                                  : 'bg-muted text-muted-foreground'
                            }`}>
                              {contact.can_communicate
                                ? 'Approved'
                                : contact.is_partially_approved
                                  ? 'Pending'
                                  : 'Not approved'}
                            </div>

                            {/* Voice Call Button */}
                            <button
                              type="button"
                              onClick={() => {
                                // Navigate to KidSpace to initiate a call
                                router.push(`/family-files/${familyFileId}/kidcoms`);
                              }}
                              disabled={!contact.can_communicate}
                              aria-label={`Call ${contact.contact_name} from KidSpace`}
                              className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${
                                contact.can_communicate
                                  ? 'bg-cg-slate-subtle text-cg-slate hover:bg-cg-slate-subtle'
                                  : 'bg-muted text-muted-foreground cursor-not-allowed'
                              }`}
                              title="Call from KidSpace"
                            >
                              <Phone className="h-4 w-4" aria-hidden="true" />
                            </button>

                            {/* Copy Invite Link Button */}
                            <button
                              onClick={() => {
                                // Link to circle contact login page, pre-fill email if available
                                const loginUrl = contact.contact_email
                                  ? `${window.location.origin}/my-circle/contact?email=${encodeURIComponent(contact.contact_email)}`
                                  : `${window.location.origin}/my-circle/contact`;
                                navigator.clipboard.writeText(loginUrl);
                                alert('Sign-in link copied.');
                              }}
                              type="button"
                              aria-label={`Copy sign-in link for ${contact.contact_name}`}
                              className="w-11 h-11 flex items-center justify-center text-cg-sage bg-cg-sage/10 hover:bg-cg-sage/20 rounded-lg transition-colors"
                              title="Copy sign-in link"
                            >
                              <Link2 className="h-4 w-4" aria-hidden="true" />
                            </button>

                            {/* Edit Contact Details */}
                            <button
                              type="button"
                              aria-label={`Edit ${contact.contact_name}'s name and photo`}
                              onClick={() => openEditContactModal(contact)}
                              className="w-11 h-11 flex items-center justify-center text-cg-amber bg-cg-amber/10 hover:bg-cg-amber/20 rounded-lg transition-colors"
                              title="Edit contact name & photo"
                            >
                              <Edit2 className="h-4 w-4" aria-hidden="true" />
                            </button>

                            {/* Edit Permissions */}
                            <button
                              type="button"
                              aria-label={`Edit call permissions for ${contact.contact_name}`}
                              onClick={() => {
                                // Find real permission for this contact
                                const realPermission = permissions.find(
                                  (p) => p.circle_contact_id === contact.id
                                );
                                if (realPermission) {
                                  openPermissionModal(realPermission);
                                } else {
                                  // Fallback: create default permission if none exists yet
                                  const defaultPermission: CirclePermission = {
                                    id: contact.id,
                                    circle_contact_id: contact.id,
                                    child_id: children.length > 0 ? children[0].id : '',
                                    family_file_id: familyFileId,
                                    can_video_call: true,
                                    can_voice_call: true,
                                    can_chat: false,
                                    can_theater: true,
                                    allowed_start_time: undefined,
                                    allowed_end_time: undefined,
                                    allowed_days: undefined,
                                    is_within_allowed_time: true,
                                    max_call_duration_minutes: 60,
                                    require_parent_present: false,
                                    created_at: '',
                                    updated_at: '',
                                  };
                                  openPermissionModal(defaultPermission);
                                }
                              }}
                              className="w-11 h-11 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                              title="Edit call permissions"
                            >
                              <Settings className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Parent Approval Details */}
                        <div className="mt-3 pt-3 border-t border-border flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                          <span className="flex items-center gap-1">
                            {contact.approved_by_parent_a_at ? (
                              <Check className="h-3.5 w-3.5 text-cg-sage-dark" aria-hidden="true" />
                            ) : (
                              <X className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            )}
                            Parent A
                            <span className="sr-only">{contact.approved_by_parent_a_at ? 'approved' : 'has not approved yet'}</span>
                          </span>
                          <span className="flex items-center gap-1">
                            {contact.approved_by_parent_b_at ? (
                              <Check className="h-3.5 w-3.5 text-cg-sage-dark" aria-hidden="true" />
                            ) : (
                              <X className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            )}
                            Parent B
                            <span className="sr-only">{contact.approved_by_parent_b_at ? 'approved' : 'has not approved yet'}</span>
                          </span>
                          {contact.contact_email && (
                            <span className="flex items-center gap-1 sm:ml-auto min-w-0">
                              <Mail className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                              {contact.contact_email}
                            </span>
                          )}
                        </div>

                        {/* Your decision: both parents must approve before the
                            contact can message or call (the server enforces it). */}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {!iApproved(contact) ? (
                            <>
                              <p className="text-sm text-foreground mr-auto">
                                {contact.is_partially_approved
                                  ? `Your co-parent approved ${contact.contact_name}. They can't message or call until you approve too.`
                                  : `${contact.contact_name} needs your approval.`}
                              </p>
                              <Button
                                onClick={() => handleApprove(contact, true)}
                                disabled={busyContactId === contact.id}
                                aria-label={`Approve ${contact.contact_name}`}
                              >
                                <Check className="h-4 w-4" aria-hidden="true" />
                                Approve
                              </Button>
                            </>
                          ) : (
                            <>
                              <p className="text-sm text-muted-foreground mr-auto">
                                {contact.can_communicate
                                  ? 'You approved this contact.'
                                  : 'You approved. Waiting for your co-parent to approve.'}
                              </p>
                              <Button
                                variant="outline"
                                onClick={() => handleApprove(contact, false)}
                                disabled={busyContactId === contact.id}
                                aria-label={`Withdraw your approval of ${contact.contact_name}`}
                              >
                                <X className="h-4 w-4" aria-hidden="true" />
                                Withdraw approval
                              </Button>
                            </>
                          )}
                          <Button
                            variant="outline"
                            onClick={() => handleRemove(contact)}
                            disabled={busyContactId === contact.id}
                            aria-label={`Remove ${contact.contact_name} from your Circle`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Remove
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}
          </div>
        </PageContainer>

        {/* Invite Dialog */}
        <Dialog
          open={showInviteModal}
          onOpenChange={(open) => {
            if (open) {
              setShowInviteModal(true);
              return;
            }
            setShowInviteModal(false);
            if (inviteSuccess) {
              setInviteSuccess(null);
              setInviteEmail('');
              setInviteContactName('');
              setInviteRelationship('');
            }
          }}
        >
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            {inviteSuccess ? (
              <>
                <DialogHeader className="items-center text-center">
                  <Check className="h-8 w-8 text-cg-sage-dark mb-2" aria-hidden="true" />
                  <DialogTitle>Invite sent</DialogTitle>
                  <DialogDescription>
                    We sent an invite to {inviteSuccess.email}.
                  </DialogDescription>
                </DialogHeader>

                <div className="bg-muted/30 rounded-xl p-4">
                  <label htmlFor="circle-invite-link" className="block text-sm text-muted-foreground mb-2">
                    Or share this link directly
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="circle-invite-link"
                      type="text"
                      value={`${window.location.origin}/my-circle/accept-invite?token=${inviteSuccess.token}`}
                      readOnly
                      className="flex-1 min-w-0 min-h-11 px-3 py-2 bg-background border border-border rounded-lg text-sm"
                    />
                    <button
                      type="button"
                      aria-label="Copy invite link"
                      onClick={() => copyInviteLink(inviteSuccess.token)}
                      className="w-11 h-11 flex items-center justify-center bg-cg-sage text-white rounded-lg hover:bg-cg-sage-dark"
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <DialogFooter>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setShowInviteModal(false);
                      setInviteSuccess(null);
                      setInviteEmail('');
                      setInviteContactName('');
                      setInviteRelationship('');
                    }}
                  >
                    Done
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle>Invite someone to your Circle</DialogTitle>
                  <DialogDescription>
                    They get an email with a link to accept. Both parents may need to approve them before they can call.
                  </DialogDescription>
                </DialogHeader>

                {error && (
                  <p role="alert" className="text-sm text-cg-error-dark bg-cg-error-subtle rounded-lg px-3 py-2">{error}</p>
                )}

                <div className="space-y-4">
                  <div>
                    <label htmlFor="circle-invite-name" className="block text-sm font-medium text-foreground mb-1">
                      Contact name *
                    </label>
                    <input
                      id="circle-invite-name"
                      type="text"
                      value={inviteContactName}
                      onChange={(e) => setInviteContactName(e.target.value)}
                      placeholder="e.g., Grandma Susan"
                      className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                    />
                  </div>

                  <div>
                    <label htmlFor="circle-invite-email" className="block text-sm font-medium text-foreground mb-1">
                      Email address *
                    </label>
                    <input
                      id="circle-invite-email"
                      autoComplete="email"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                    />
                  </div>

                  <div>
                    <label htmlFor="circle-invite-relationship" className="block text-sm font-medium text-foreground mb-1">
                      Relationship
                    </label>
                    <select
                      id="circle-invite-relationship"
                      value={inviteRelationship}
                      onChange={(e) => setInviteRelationship(e.target.value)}
                      className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                    >
                      <option value="">Choose a relationship…</option>
                      {RELATIONSHIP_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  {children.length > 1 && (
                    <fieldset>
                      <legend className="block text-sm font-medium text-foreground mb-1">
                        Who can they talk to? *
                      </legend>
                      <div className="flex flex-wrap gap-3">
                        {children.map((child) => {
                          const checked = inviteChildIds.includes(child.id);
                          return (
                            <label key={child.id} className="flex min-h-11 items-center gap-2 text-sm text-foreground">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setInviteChildIds((prev) =>
                                    checked ? prev.filter((id) => id !== child.id) : [...prev, child.id]
                                  )
                                }
                                className="h-4 w-4 accent-cg-sage"
                              />
                              {child.first_name}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}

                  <div>
                    <label htmlFor="circle-invite-room" className="block text-sm font-medium text-foreground mb-1">
                      Room number
                    </label>
                    <select
                      id="circle-invite-room"
                      value={inviteRoomNumber}
                      onChange={(e) => setInviteRoomNumber(parseInt(e.target.value))}
                      className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                    >
                      {[3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                        const room = rooms.find((r) => r.room_number === num);
                        return (
                          <option key={num} value={num} disabled={room?.is_assigned}>
                            Room {num} {room?.is_assigned ? `(${room.room_name || 'Taken'})` : '(Available)'}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <DialogFooter className="gap-3">
                  <Button variant="outline" className="flex-1" onClick={() => setShowInviteModal(false)}>
                    Cancel
                  </Button>
                  <Button className="flex-1" onClick={handleSendInvite} disabled={isInviting}>
                    {isInviting ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        Sending invite…
                      </>
                    ) : (
                      <>
                        <Mail className="h-5 w-5" aria-hidden="true" />
                        Send invite
                      </>
                    )}
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Edit Contact Dialog */}
        <Dialog
          open={showEditContactModal && !!editingContact}
          onOpenChange={(open) => {
            if (!open) setShowEditContactModal(false);
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Edit contact</DialogTitle>
              <DialogDescription>Change the name and photo your children see for this contact.</DialogDescription>
            </DialogHeader>

            {error && (
              <p role="alert" className="text-sm text-cg-error-dark bg-cg-error-subtle rounded-lg px-3 py-2">{error}</p>
            )}

            {/* Photo Upload */}
            <div className="flex flex-col items-center">
              <label className="cursor-pointer group flex flex-col items-center gap-2 rounded-lg p-1 focus-within:ring-2 focus-within:ring-cg-sage">
                <span className="w-20 h-20 rounded-full bg-cg-sage-subtle flex items-center justify-center overflow-hidden border-2 border-border group-hover:border-cg-sage transition-colors">
                  {editPhotoPreview ? (
                    <img src={editPhotoPreview} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-2xl font-bold text-cg-sage" aria-hidden="true">{editContactName.charAt(0).toUpperCase()}</span>
                  )}
                </span>
                <span className="text-sm text-muted-foreground">Change photo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setEditPhotoFile(file);
                      setEditPhotoPreview(URL.createObjectURL(file));
                    }
                  }}
                />
              </label>
            </div>

            {/* Contact Name */}
            <div className="space-y-1.5">
              <label htmlFor="circle-edit-name" className="text-sm font-medium text-foreground">Contact name</label>
              <input
                id="circle-edit-name"
                type="text"
                value={editContactName}
                onChange={(e) => setEditContactName(e.target.value)}
                className="w-full min-h-11 px-4 py-2.5 border border-border rounded-xl bg-background text-foreground focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-colors"
                placeholder="Enter name…"
              />
            </div>

            {/* Relationship */}
            <div className="space-y-1.5">
              <label htmlFor="circle-edit-relationship" className="text-sm font-medium text-foreground">Relationship</label>
              <select
                id="circle-edit-relationship"
                value={editRelationship}
                onChange={(e) => setEditRelationship(e.target.value)}
                className="w-full min-h-11 px-4 py-2.5 border border-border rounded-xl bg-background text-foreground focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-colors"
              >
                <option value="">Choose a relationship…</option>
                <option value="grandparent">Grandparent</option>
                <option value="aunt">Aunt</option>
                <option value="uncle">Uncle</option>
                <option value="sibling">Sibling</option>
                <option value="cousin">Cousin</option>
                <option value="family_friend">Family friend</option>
                <option value="therapist">Therapist</option>
                <option value="tutor">Tutor</option>
                <option value="other">Other</option>
              </select>
            </div>

            {/* Actions */}
            <DialogFooter className="gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowEditContactModal(false)}>
                Cancel
              </Button>
              <Button
                className="flex-1"
                onClick={handleSaveContactEdit}
                disabled={isSavingContact || !editContactName.trim()}
              >
                {isSavingContact ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                {isSavingContact ? 'Saving contact…' : 'Save contact'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Permission Dialog */}
        <Dialog
          open={showPermissionModal && !!editingPermission}
          onOpenChange={(open) => {
            if (!open) setShowPermissionModal(false);
          }}
        >
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit call permissions</DialogTitle>
              <DialogDescription>Choose how and when this contact can reach your children.</DialogDescription>
            </DialogHeader>

            {error && (
              <p role="alert" className="text-sm text-cg-error-dark bg-cg-error-subtle rounded-lg px-3 py-2">{error}</p>
            )}

            <div className="space-y-6">
              {/* Each child has their own rules for this contact. */}
              {editingPermission && permissions.filter((p) => p.circle_contact_id === editingPermission.circle_contact_id).length > 1 && (
                <div>
                  <label htmlFor="perm-child" className="block text-sm font-medium text-foreground mb-1">
                    For which child
                  </label>
                  <select
                    id="perm-child"
                    value={editingPermission.id}
                    onChange={(e) => {
                      const next = permissions.find((p) => p.id === e.target.value);
                      if (next) openPermissionModal(next);
                    }}
                    className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                  >
                    {permissions
                      .filter((p) => p.circle_contact_id === editingPermission.circle_contact_id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {children.find((c) => c.id === p.child_id)?.first_name || 'Child'}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {/* Communication Types */}
              <div>
                <p id="perm-types-label" className="block text-sm font-medium text-foreground mb-3">
                  Ways to connect
                </p>
                <div className="grid grid-cols-2 gap-3" role="group" aria-labelledby="perm-types-label">
                  {[
                    { key: 'can_video_call', icon: Video, label: 'Video calls' },
                    { key: 'can_voice_call', icon: Phone, label: 'Voice calls' },
                    { key: 'can_chat', icon: MessageCircle, label: 'Chat' },
                    { key: 'can_theater', icon: Film, label: 'Watch together' },
                  ].map(({ key, icon: Icon, label }) => {
                    const isOn = Boolean(permissionForm[key as keyof typeof permissionForm]);
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={isOn}
                        onClick={() => setPermissionForm((prev) => ({ ...prev, [key]: !prev[key as keyof typeof prev] }))}
                        className={`flex min-h-11 items-center gap-2 p-3 rounded-xl border-2 transition-colors ${
                          isOn
                            ? 'bg-cg-sage-subtle border-cg-sage/40 text-cg-sage-dark'
                            : 'bg-muted/30 border-border text-muted-foreground'
                        }`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                        <span className="font-medium text-sm">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Time Restrictions */}
              <fieldset>
                <legend className="block text-sm font-medium text-foreground mb-3">
                  <Clock className="h-4 w-4 inline mr-1" aria-hidden="true" />
                  Allowed hours (optional)
                </legend>
                <div className="flex gap-3 items-center">
                  <label htmlFor="perm-start" className="sr-only">From</label>
                  <input
                    id="perm-start"
                    type="time"
                    value={permissionForm.allowed_hours_start}
                    onChange={(e) => setPermissionForm((prev) => ({ ...prev, allowed_hours_start: e.target.value }))}
                    aria-describedby="perm-hours-hint"
                    className="flex-1 min-w-0 min-h-11 px-3 py-2 border border-border rounded-lg focus:ring-2 focus:ring-cg-sage bg-background text-foreground"
                  />
                  <span className="text-muted-foreground" aria-hidden="true">to</span>
                  <label htmlFor="perm-end" className="sr-only">To</label>
                  <input
                    id="perm-end"
                    type="time"
                    value={permissionForm.allowed_hours_end}
                    onChange={(e) => setPermissionForm((prev) => ({ ...prev, allowed_hours_end: e.target.value }))}
                    aria-describedby="perm-hours-hint"
                    className="flex-1 min-w-0 min-h-11 px-3 py-2 border border-border rounded-lg focus:ring-2 focus:ring-cg-sage bg-background text-foreground"
                  />
                </div>
                <p id="perm-hours-hint" className="text-sm text-muted-foreground mt-1">Leave blank to allow any time.</p>
              </fieldset>

              {/* Day Restrictions */}
              <div>
                <p id="perm-days-label" className="block text-sm font-medium text-foreground mb-3">
                  <Calendar className="h-4 w-4 inline mr-1" aria-hidden="true" />
                  Allowed days (optional)
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="perm-days-label">
                  {['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={permissionForm.allowed_days.includes(day)}
                      aria-label={day.charAt(0).toUpperCase() + day.slice(1)}
                      onClick={() => toggleDay(day)}
                      className={`min-h-11 min-w-11 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                        permissionForm.allowed_days.includes(day)
                          ? 'bg-cg-sage-subtle text-cg-sage-dark'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {day.charAt(0).toUpperCase() + day.slice(1, 3)}
                    </button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground mt-1">Leave all unselected to allow every day.</p>
              </div>
            </div>

            <DialogFooter className="gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowPermissionModal(false)}>
                Cancel
              </Button>
              <Button className="flex-1" onClick={handleUpdatePermission} disabled={isSavingPermission}>
                {isSavingPermission ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    Saving permissions…
                  </>
                ) : (
                  'Save permissions'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Child Setup Dialog */}
        <Dialog open={showChildSetupModal} onOpenChange={setShowChildSetupModal}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Set up a child account</DialogTitle>
              <DialogDescription>Your child signs in to KidSpace with this name, avatar and PIN.</DialogDescription>
            </DialogHeader>

            {error && (
              <p role="alert" className="text-sm text-cg-error-dark bg-cg-error-subtle rounded-lg px-3 py-2">{error}</p>
            )}

            {selectedChildNeedsConsent ? (
              <div className="space-y-4">
                {children.length > 1 && (
                  <div>
                    <label htmlFor="child-consent-child" className="block text-sm font-medium text-foreground mb-1">
                      Child
                    </label>
                    <select
                      id="child-consent-child"
                      value={selectedChildId}
                      onChange={(e) => setSelectedChildId(e.target.value)}
                      className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                    >
                      {children.map((child) => (
                        <option key={child.id} value={child.id}>
                          {child.first_name} {child.last_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <ParentalConsentFlow
                  key={selectedChildId}
                  childId={selectedChildId}
                  childName={selectedChildName}
                  subscriptionMayQualify={subscriptionMayQualify}
                  onCancel={() => setShowChildSetupModal(false)}
                  onComplete={() => void loadConsent()}
                />
              </div>
            ) : (
            <>
            <div className="space-y-4">
              <div>
                <label htmlFor="child-setup-child" className="block text-sm font-medium text-foreground mb-1">
                  Child
                </label>
                <select
                  id="child-setup-child"
                  value={selectedChildId}
                  onChange={(e) => setSelectedChildId(e.target.value)}
                  className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                >
                  <option value="">Choose a child…</option>
                  {children.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.first_name} {child.last_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="child-setup-name" className="block text-sm font-medium text-foreground mb-1">
                  Child&apos;s sign-in name
                </label>
                <input
                  id="child-setup-name"
                  type="text"
                  value={childSetupName}
                  onChange={(e) => setChildSetupName(e.target.value)}
                  placeholder="e.g., Emma"
                  className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground"
                />
              </div>

              <div>
                <label htmlFor="child-setup-pin" className="block text-sm font-medium text-foreground mb-1">
                  PIN (4 to 6 digits)
                </label>
                <input
                  id="child-setup-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  value={childSetupPin}
                  onChange={(e) => setChildSetupPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="1234"
                  aria-describedby="child-setup-pin-hint"
                  className="w-full min-h-11 px-4 py-2 border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage bg-background text-foreground text-center text-2xl tracking-widest"
                />
                <p id="child-setup-pin-hint" className="text-sm text-muted-foreground mt-1">Pick something easy for your child to remember.</p>
              </div>

              <div>
                <p id="child-setup-avatar-label" className="block text-sm font-medium text-foreground mb-2">
                  Avatar
                </p>
                {/* Emoji here are the avatar choices the child will see in KidSpace, not UI icons. */}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2" role="group" aria-labelledby="child-setup-avatar-label">
                  {[
                    { id: 'lion', emoji: '🦁' },
                    { id: 'panda', emoji: '🐼' },
                    { id: 'unicorn', emoji: '🦄' },
                    { id: 'bear', emoji: '🐻' },
                    { id: 'cat', emoji: '🐱' },
                    { id: 'dog', emoji: '🐶' },
                    { id: 'rabbit', emoji: '🐰' },
                    { id: 'fox', emoji: '🦊' },
                    { id: 'koala', emoji: '🐨' },
                    { id: 'penguin', emoji: '🐧' },
                    { id: 'monkey', emoji: '🐵' },
                    { id: 'dragon', emoji: '🐉' },
                  ].map((avatar) => (
                    <button
                      key={avatar.id}
                      type="button"
                      aria-label={avatar.id.charAt(0).toUpperCase() + avatar.id.slice(1)}
                      aria-pressed={childSetupAvatar === avatar.id}
                      onClick={() => setChildSetupAvatar(avatar.id)}
                      className={`min-h-11 p-2 text-2xl rounded-xl border-2 transition-colors ${
                        childSetupAvatar === avatar.id
                          ? 'border-cg-sage bg-cg-sage/10'
                          : 'border-border hover:border-muted-foreground'
                      }`}
                    >
                      <span aria-hidden="true">{avatar.emoji}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter className="gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowChildSetupModal(false)}>
                Cancel
              </Button>
              <Button className="flex-1" onClick={handleSetupChildUser} disabled={isSettingUpChild}>
                {isSettingUpChild ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    Creating account…
                  </>
                ) : (
                  'Create account'
                )}
              </Button>
            </DialogFooter>
            </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}

// --- Messages Section Component ---
interface MessagesSectionProps {
  familyFileId: string;
  childList: FamilyFileChild[];
  contacts: CircleContact[];
}

interface ConversationPreview {
  childId: string;
  childName: string;
  contactId: string;
  contactName: string;
  contactRelationship: string;
  lastMessage?: string;
  lastMessageAt?: string;
  senderName?: string;
}

function MessagesSection({ familyFileId, childList: childrenList, contacts }: MessagesSectionProps) {
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const hasPairs = childrenList.length > 0 && contacts.length > 0;

  // Builds the previews first and only sets state in promise callbacks, so this can run from an effect.
  function loadConversations() {
    return (async () => {
      const previews: ConversationPreview[] = [];

      // For each child-contact pair, try to fetch the most recent message
      const approvedContacts = contacts.filter((c) => c.can_communicate && c.is_active !== false);

      for (const child of childrenList) {
        for (const contact of approvedContacts) {
          try {
            const result = await circleMessagesAPI.getConversationAsParent(child.id, contact.id, 0, 1);
            const lastMsg = result.items.length > 0 ? result.items[0] : undefined;
            previews.push({
              childId: child.id,
              childName: child.first_name,
              contactId: contact.id,
              contactName: contact.contact_name,
              contactRelationship: contact.relationship_type,
              lastMessage: lastMsg?.content,
              lastMessageAt: lastMsg?.sent_at,
              senderName: lastMsg?.sender_name,
            });
          } catch {
            // Conversation may not exist yet — still show the pair
            previews.push({
              childId: child.id,
              childName: child.first_name,
              contactId: contact.id,
              contactName: contact.contact_name,
              contactRelationship: contact.relationship_type,
            });
          }
        }
      }

      // Sort: conversations with messages first, then by most recent
      previews.sort((a, b) => {
        if (a.lastMessageAt && !b.lastMessageAt) return -1;
        if (!a.lastMessageAt && b.lastMessageAt) return 1;
        if (a.lastMessageAt && b.lastMessageAt) {
          return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
        }
        return 0;
      });

      return previews;
    })()
      .then((previews) => setConversations(previews))
      .catch((err: unknown) => {
        console.error('Error loading conversations:', err);
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    if (!hasPairs) return;
    void loadConversations();
  }, [childrenList, contacts]);

  function formatTimeAgo(dateStr: string): string {
    const now = new Date();
    const date = new Date(dateStr);
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  }

  if (hasPairs && isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-16" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
        <p className="mt-3 text-muted-foreground text-sm">Loading conversations…</p>
      </div>
    );
  }

  if (!hasPairs || conversations.length === 0) {
    return (
      <div className="bg-card border border-border rounded-2xl p-12 text-center">
        <MessageCircle className="h-10 w-10 text-cg-sage mx-auto mb-6" aria-hidden="true" />
        <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
          No conversations yet
        </h3>
        <p className="text-muted-foreground">
          {contacts.length === 0
            ? 'Messages between your children and their Circle show up here. Invite a contact to get started.'
            : 'Messages between your children and approved contacts show up here.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
          Conversations
        </h2>
        <span className="text-sm text-muted-foreground font-medium">
          {conversations.length} conversation{conversations.length !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="space-y-2">
        {conversations.map((convo) => (
          <Link
            key={`${convo.childId}-${convo.contactId}`}
            href={`/family-files/${familyFileId}/my-circle/messages/${convo.childId}/${convo.contactId}`}
            className="block w-full bg-card border border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-4 text-left"
          >
            <div className="flex items-center gap-3">
              {/* Avatar */}
              <div className="w-11 h-11 rounded-xl bg-cg-sage-subtle flex items-center justify-center flex-shrink-0" aria-hidden="true">
                {(() => {
                  const ConvoIcon = relationshipIcon(convo.contactRelationship);
                  return <ConvoIcon className="h-5 w-5 text-cg-sage-dark" />;
                })()}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-foreground text-sm truncate">
                    {convo.contactName}
                  </h3>
                  <span className="text-sm text-muted-foreground">
                    &amp; {convo.childName}
                  </span>
                </div>
                {convo.lastMessage ? (
                  <p className="text-sm text-muted-foreground truncate mt-0.5">
                    <span className="font-medium">{convo.senderName}: </span>
                    {convo.lastMessage}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground italic mt-0.5">
                    No messages yet. Open this conversation to send the first one.
                  </p>
                )}
              </div>

              {/* Timestamp */}
              {convo.lastMessageAt && (
                <span className="text-sm text-muted-foreground flex-shrink-0">
                  {formatTimeAgo(convo.lastMessageAt)}
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>

      {/* ARIA Safety Note */}
      <div className="bg-muted/30 border border-border rounded-xl p-3 flex items-start gap-2">
        <Sparkles className="h-4 w-4 text-cg-sage mt-0.5 flex-shrink-0" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">
          All messages are monitored by <strong className="text-foreground">ARIA</strong> for child safety. You can view any conversation and send messages as a parent.
        </p>
      </div>
    </div>
  );
}
