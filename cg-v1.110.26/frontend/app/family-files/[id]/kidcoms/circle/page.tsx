'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import {
  Users,
  Plus,
  Check,
  Loader2,
  Mail,
  Phone,
  Edit,
  Trash2,
  Link2,
  CheckCircle,
  Clock,
  AlertCircle,
  Video,
  PhoneCall,
  MessageCircle,
  Film,
  Shield,
  ChevronDown,
  ChevronUp,
  Settings,
  Calendar,
} from 'lucide-react';
import {
  circleAPI,
  familyFilesAPI,
  myCircleAPI,
  CircleContact,
  CircleContactCreate,
  RelationshipChoice,
  CirclePermission,
  FamilyFileChild,
} from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import {
  CGCard,
  CGCardHeader,
  CGCardTitle,
  CGCardContent,
  CGButton,
  CGAvatar,
  CGEmptyState,
} from '@/components/cg';
import { Sparkles } from 'lucide-react';

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : '';
}

const DAYS_OF_WEEK = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

interface PermissionFormData {
  can_video_call: boolean;
  can_voice_call: boolean;
  can_chat: boolean;
  can_theater: boolean;
  allowed_days: number[];
  allowed_start_time: string;
  allowed_end_time: string;
  max_call_duration_minutes: number;
  require_parent_present: boolean;
}

const DEFAULT_PERMISSION: PermissionFormData = {
  can_video_call: true,
  can_voice_call: true,
  can_chat: true,
  can_theater: true,
  allowed_days: [0, 1, 2, 3, 4, 5, 6], // All days
  allowed_start_time: '09:00',
  allowed_end_time: '20:00',
  max_call_duration_minutes: 60,
  require_parent_present: false,
};

export default function CircleManagementPage() {
  const params = useParams();
  const familyFileId = params.id as string;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [familyTitle, setFamilyTitle] = useState<string>('');
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [children, setChildren] = useState<FamilyFileChild[]>([]);
  const [permissions, setPermissions] = useState<CirclePermission[]>([]);
  const [relationshipChoices, setRelationshipChoices] = useState<RelationshipChoice[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingContact, setEditingContact] = useState<CircleContact | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expandedContactId, setExpandedContactId] = useState<string | null>(null);
  const [savingPermission, setSavingPermission] = useState<string | null>(null);
  const [approvingContactId, setApprovingContactId] = useState<string | null>(null);

  const [formData, setFormData] = useState<CircleContactCreate>({
    family_file_id: familyFileId,
    contact_name: '',
    contact_email: '',
    contact_phone: '',
    relationship_type: 'other',
    notes: '',
  });

  // State is only set in promise callbacks, so this can run from an effect.
  function loadData() {
    return Promise.all([
      circleAPI.list(familyFileId, { includeInactive: true }),
      familyFilesAPI.get(familyFileId),
      circleAPI.getRelationshipChoices(),
      familyFilesAPI.getChildren(familyFileId),
      myCircleAPI.listPermissions(familyFileId),
    ])
      .then(([contactsData, familyData, choices, childrenData, permissionsData]) => {
        setContacts(contactsData.items);
        setFamilyTitle(familyData.title);
        setRelationshipChoices(choices);
        setChildren(childrenData.items);
        setPermissions(permissionsData.items);
      })
      .catch((err: unknown) => {
        console.error('Error loading circle data:', err);
        setError("We couldn't load your Circle contacts. Check your connection and refresh the page.");
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    void loadData();
  }, [familyFileId]);

  function getPermissionForContactAndChild(contactId: string, childId: string): CirclePermission | undefined {
    return permissions.find(
      (p) => p.circle_contact_id === contactId && p.child_id === childId
    );
  }

  function getPermissionFormData(contactId: string, childId: string): PermissionFormData {
    const existing = getPermissionForContactAndChild(contactId, childId);
    if (existing) {
      return {
        can_video_call: existing.can_video_call,
        can_voice_call: existing.can_voice_call,
        can_chat: existing.can_chat,
        can_theater: existing.can_theater,
        allowed_days: existing.allowed_days || [0, 1, 2, 3, 4, 5, 6],
        allowed_start_time: existing.allowed_start_time || '09:00',
        allowed_end_time: existing.allowed_end_time || '20:00',
        max_call_duration_minutes: existing.max_call_duration_minutes || 60,
        require_parent_present: existing.require_parent_present,
      };
    }
    return { ...DEFAULT_PERMISSION };
  }

  async function handleSavePermission(
    contactId: string,
    childId: string,
    data: PermissionFormData
  ) {
    const key = `${contactId}-${childId}`;
    setSavingPermission(key);

    try {
      const existing = getPermissionForContactAndChild(contactId, childId);

      if (existing) {
        // Update existing permission
        const updated = await myCircleAPI.updatePermission(existing.id, data);
        setPermissions((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
      } else {
        // Create new permission
        const created = await myCircleAPI.createPermission({
          circle_contact_id: contactId,
          child_id: childId,
          ...data,
        });
        setPermissions((prev) => [...prev, created]);
      }
    } catch (err) {
      console.error('Error saving permission:', err);
      setError("We couldn't save these permissions. Try again in a moment.");
    } finally {
      setSavingPermission(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.contact_name.trim()) return;

    try {
      setIsSubmitting(true);

      if (editingContact) {
        const updated = await circleAPI.update(editingContact.id, {
          contact_name: formData.contact_name,
          contact_email: formData.contact_email,
          contact_phone: formData.contact_phone,
          relationship_type: formData.relationship_type,
          notes: formData.notes,
        });
        setContacts((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c))
        );
      } else {
        const newContact = await circleAPI.create({
          ...formData,
          family_file_id: familyFileId,
        });
        setContacts((prev) => [...prev, newContact]);
      }

      resetForm();
    } catch (err) {
      console.error('Error saving contact:', err);
      setError("We couldn't save this contact. Check the details and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleApprove(contactId: string, approved: boolean) {
    try {
      setApprovingContactId(contactId);
      setError(null);
      const updated = await circleAPI.approve(contactId, approved);
      setContacts((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c))
      );
    } catch (err: unknown) {
      console.error('Error updating approval:', err);
      setError(errorText(err) || "We couldn't update the approval. Try again in a moment.");
    } finally {
      setApprovingContactId(null);
    }
  }

  async function handleDelete(contactId: string) {
    if (!confirm('Remove this contact from your Circle? They will no longer be able to reach your children.')) return;

    try {
      await circleAPI.delete(contactId);
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
    } catch (err) {
      console.error('Error deleting contact:', err);
    }
  }

  async function handleSendInvite(contactId: string) {
    try {
      // Use the correct endpoint that creates a CircleUser and returns the invite URL
      const result = await myCircleAPI.inviteExistingCircleUser(contactId);

      // Copy the invite URL to clipboard
      if (result.invite_url) {
        await navigator.clipboard.writeText(result.invite_url);
        alert(`Invite link copied. Send it to your contact:\n\n${result.invite_url}`);
      } else {
        alert("The invite was created, but we couldn't get its link. Refresh the page and try again.");
      }
    } catch (err: unknown) {
      console.error('Error sending invite:', err);
      // If invite already exists, try to show a helpful message
      if (errorText(err).includes('already')) {
        alert('This contact already has an invite. Ask them to check their email, including the spam folder.');
      } else {
        alert(errorText(err) || "We couldn't create the invite. Try again in a moment.");
      }
    }
  }

  function startEdit(contact: CircleContact) {
    setEditingContact(contact);
    setFormData({
      family_file_id: familyFileId,
      contact_name: contact.contact_name,
      contact_email: contact.contact_email || '',
      contact_phone: contact.contact_phone || '',
      relationship_type: contact.relationship_type,
      notes: contact.notes || '',
    });
    setShowAddForm(true);
  }

  function resetForm() {
    setShowAddForm(false);
    setEditingContact(null);
    setFormData({
      family_file_id: familyFileId,
      contact_name: '',
      contact_email: '',
      contact_phone: '',
      relationship_type: 'other',
      notes: '',
    });
  }

  function getApprovalStatus(contact: CircleContact) {
    if (contact.is_fully_approved) {
      return { icon: CheckCircle, color: 'text-cg-sage-dark', text: 'Approved' };
    }
    if (contact.is_partially_approved) {
      return { icon: Clock, color: 'text-cg-amber', text: 'Waiting for approval' };
    }
    return { icon: AlertCircle, color: 'text-muted-foreground', text: 'Not approved' };
  }

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-cg-background">
          <Navigation />
          <div className="flex flex-col items-center justify-center pt-32" role="status">
            <Sparkles className="h-8 w-8 text-cg-sage animate-pulse" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium">Loading your Circle…</p>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-cg-background pb-20 lg:pb-0">
        <Navigation />

        <PageContainer>
          {/* Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
              <Users className="h-6 w-6 text-cg-sage" aria-hidden="true" />
              <div>
                <h1 className="text-xl font-semibold text-foreground">Circle</h1>
                <p className="text-sm text-muted-foreground">{familyTitle}</p>
              </div>
            </div>
            <CGButton
              variant="primary"
              size="sm"
              onClick={() => setShowAddForm(true)}
            >
              <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
              Add contact
            </CGButton>
          </div>

          {error && (
            <CGCard variant="default" className="mb-6 border-cg-error/30 bg-cg-error-subtle">
              <CGCardContent className="py-4">
                <p role="alert" className="text-cg-error-dark font-medium">{error}</p>
              </CGCardContent>
            </CGCard>
          )}

          {/* Add/Edit Form */}
          {showAddForm && (
            <CGCard variant="elevated" className="mb-6">
              <CGCardHeader>
                <CGCardTitle>
                  {editingContact ? 'Edit contact' : 'Add a contact'}
                </CGCardTitle>
              </CGCardHeader>
              <CGCardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="circle-contact-name" className="block text-sm font-medium text-foreground mb-1">
                        Name *
                      </label>
                      <input id="circle-contact-name"
                        type="text"
                        value={formData.contact_name}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, contact_name: e.target.value }))
                        }
                        className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="circle-contact-relationship" className="block text-sm font-medium text-foreground mb-1">
                        Relationship
                      </label>
                      <select id="circle-contact-relationship"
                        value={formData.relationship_type}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, relationship_type: e.target.value }))
                        }
                        className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                      >
                        {relationshipChoices.map((choice) => (
                          <option key={choice.value} value={choice.value}>
                            {choice.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="circle-contact-email" className="block text-sm font-medium text-foreground mb-1">
                        Email
                      </label>
                      <input id="circle-contact-email" autoComplete="email"
                        type="email"
                        value={formData.contact_email}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, contact_email: e.target.value }))
                        }
                        className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label htmlFor="circle-contact-phone" className="block text-sm font-medium text-foreground mb-1">
                        Phone
                      </label>
                      <input id="circle-contact-phone" autoComplete="tel"
                        type="tel"
                        value={formData.contact_phone}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, contact_phone: e.target.value }))
                        }
                        className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="circle-contact-notes" className="block text-sm font-medium text-foreground mb-1">
                      Notes
                    </label>
                    <textarea id="circle-contact-notes"
                      value={formData.notes}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, notes: e.target.value }))
                      }
                      rows={2}
                      className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                    />
                  </div>
                  <div className="flex justify-end gap-3">
                    <CGButton
                      type="button"
                      variant="ghost"
                      onClick={resetForm}
                    >
                      Cancel
                    </CGButton>
                    <CGButton
                      type="submit"
                      variant="primary"
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                          <span className="sr-only">Saving contact</span>
                        </>
                      ) : editingContact ? (
                        'Save changes'
                      ) : (
                        'Add contact'
                      )}
                    </CGButton>
                  </div>
                </form>
              </CGCardContent>
            </CGCard>
          )}

          {/* Contacts List */}
          {contacts.length === 0 ? (
            <CGCard variant="elevated" className="p-8">
              <CGEmptyState
                icon={<Users className="h-8 w-8" aria-hidden="true" />}
                title="No Circle contacts yet"
                description="Grandparents, aunts, uncles and family friends you approve show up here."
                action={{
                  label: "Add your first contact",
                  onClick: () => setShowAddForm(true),
                }}
              />
            </CGCard>
          ) : (
            <div className="space-y-4">
              {contacts.map((contact) => {
                const status = getApprovalStatus(contact);
                const StatusIcon = status.icon;
                const isExpanded = expandedContactId === contact.id;

                return (
                  <CGCard
                    key={contact.id}
                    variant="elevated"
                    className={!contact.is_active ? 'opacity-50' : ''}
                  >
                    {/* Contact Header */}
                    <CGCardContent className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-4 min-w-0 flex-1">
                          <CGAvatar name={contact.contact_name} size="lg" color="sage" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h3 className="font-semibold text-foreground">
                                {contact.contact_name}
                              </h3>
                              <span className={`flex items-center gap-1 text-sm ${status.color}`}>
                                <StatusIcon className="h-4 w-4" aria-hidden="true" />
                                <span>{status.text}</span>
                              </span>
                            </div>
                            <p className="text-sm text-muted-foreground capitalize">
                              {contact.relationship_type.replace('_', ' ')}
                            </p>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 mt-2 text-sm text-muted-foreground">
                              {contact.contact_email && (
                                <span className="flex items-center gap-1 min-w-0">
                                  <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                                  <span className="truncate">{contact.contact_email}</span>
                                </span>
                              )}
                              {contact.contact_phone && (
                                <span className="flex items-center gap-1 min-w-0">
                                  <Phone className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                                  <span className="truncate">{contact.contact_phone}</span>
                                </span>
                              )}
                            </div>
                            {contact.notes && (
                              <p className="mt-2 text-sm text-muted-foreground">{contact.notes}</p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                          {!contact.is_fully_approved && (
                            <button
                              type="button"
                              onClick={() => handleApprove(contact.id, true)}
                              disabled={approvingContactId === contact.id}
                              className="w-11 h-11 flex items-center justify-center text-cg-sage-dark hover:bg-cg-sage-subtle rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Approve"
                              aria-label={`Approve ${contact.contact_name}`}
                            >
                              {approvingContactId === contact.id ? (
                                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Check className="h-5 w-5" aria-hidden="true" />
                              )}
                            </button>
                          )}

                          {contact.contact_email && (
                            <button
                              type="button"
                              onClick={() => handleSendInvite(contact.id)}
                              className="w-11 h-11 flex items-center justify-center text-cg-sage hover:bg-cg-sage-subtle rounded-lg transition-colors"
                              title="Copy invite link"
                              aria-label={`Copy invite link for ${contact.contact_name}`}
                            >
                              <Link2 className="h-5 w-5" aria-hidden="true" />
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label={`Edit ${contact.contact_name}`}
                            onClick={() => startEdit(contact)}
                            className="w-11 h-11 flex items-center justify-center text-muted-foreground hover:bg-muted rounded-lg transition-colors"
                            title="Edit"
                          >
                            <Edit className="h-5 w-5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            aria-label={`Remove ${contact.contact_name} from Circle`}
                            onClick={() => handleDelete(contact.id)}
                            className="w-11 h-11 flex items-center justify-center text-cg-error hover:bg-cg-error-subtle rounded-lg transition-colors"
                            title="Remove"
                          >
                            <Trash2 className="h-5 w-5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </CGCardContent>

                    {/* Permissions Toggle */}
                    {contact.is_fully_approved && children.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpandedContactId(isExpanded ? null : contact.id)}
                        aria-expanded={isExpanded}
                        className="w-full min-h-11 px-4 py-3 bg-muted/50 border-t border-border flex items-center justify-between hover:bg-muted transition-colors"
                      >
                        <div className="flex items-center gap-2 text-foreground">
                          <Settings className="h-4 w-4" aria-hidden="true" />
                          <span className="text-sm font-medium">Communication permissions</span>
                          <span className="text-sm text-muted-foreground">
                            ({children.length} {children.length === 1 ? 'child' : 'children'})
                          </span>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    {/* Permissions Panel */}
                    {isExpanded && contact.is_fully_approved && (
                      <div className="border-t border-border bg-muted/30 p-4">
                        <div className="space-y-6">
                          {children.map((child) => (
                            <PermissionPanel
                              key={child.id}
                              contact={contact}
                              child={child}
                              initialData={getPermissionFormData(contact.id, child.id)}
                              onSave={(data) => handleSavePermission(contact.id, child.id, data)}
                              isSaving={savingPermission === `${contact.id}-${child.id}`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </CGCard>
                );
              })}
            </div>
          )}
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}

// Permission Panel Component
interface PermissionPanelProps {
  contact: CircleContact;
  child: FamilyFileChild;
  initialData: PermissionFormData;
  onSave: (data: PermissionFormData) => Promise<void>;
  isSaving: boolean;
}

function PermissionPanel({ contact, child, initialData, onSave, isSaving }: PermissionPanelProps) {
  const idPrefix = `perm-${contact.id}-${child.id}`;
  const [formData, setFormData] = useState<PermissionFormData>(initialData);
  const [hasChanges, setHasChanges] = useState(false);

  function updateField<K extends keyof PermissionFormData>(
    field: K,
    value: PermissionFormData[K]
  ) {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setHasChanges(true);
  }

  function toggleDay(day: number) {
    const newDays = formData.allowed_days.includes(day)
      ? formData.allowed_days.filter((d) => d !== day)
      : [...formData.allowed_days, day].sort((a, b) => a - b);
    updateField('allowed_days', newDays);
  }

  async function handleSave() {
    await onSave(formData);
    setHasChanges(false);
  }

  return (
    <div className="bg-card rounded-lg border border-border p-4">
      {/* Child Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div aria-hidden="true" className="w-10 h-10 rounded-full bg-cg-sage-subtle flex items-center justify-center">
            <span className="text-cg-sage font-semibold">
              {child.first_name[0]}
            </span>
          </div>
          <div>
            <h4 className="font-medium text-foreground">{child.first_name}</h4>
            <p className="text-sm text-muted-foreground">
              Permissions for {contact.contact_name}
            </p>
          </div>
        </div>
        {hasChanges && (
          <CGButton
            onClick={handleSave}
            disabled={isSaving}
            variant="primary"
            size="sm"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span className="sr-only">Saving permissions</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4 mr-1" aria-hidden="true" />
                <span>Save permissions</span>
              </>
            )}
          </CGButton>
        )}
      </div>

      {/* Communication Methods */}
      <div className="mb-4">
        <p id={`${idPrefix}-methods`} className="block text-sm font-medium text-foreground mb-2">
          Allowed communication
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2" role="group" aria-labelledby={`${idPrefix}-methods`}>
          <button
            type="button"
            onClick={() => updateField('can_video_call', !formData.can_video_call)}
            aria-pressed={formData.can_video_call}
            className={`flex min-h-11 items-center justify-center gap-2 p-2 rounded-lg border transition-colors ${
              formData.can_video_call
                ? 'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark'
                : 'bg-muted border-border text-muted-foreground'
            }`}
          >
            <Video className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm">Video</span>
          </button>
          <button
            type="button"
            onClick={() => updateField('can_voice_call', !formData.can_voice_call)}
            aria-pressed={formData.can_voice_call}
            className={`flex min-h-11 items-center justify-center gap-2 p-2 rounded-lg border transition-colors ${
              formData.can_voice_call
                ? 'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark'
                : 'bg-muted border-border text-muted-foreground'
            }`}
          >
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm">Voice</span>
          </button>
          <button
            type="button"
            onClick={() => updateField('can_chat', !formData.can_chat)}
            aria-pressed={formData.can_chat}
            className={`flex min-h-11 items-center justify-center gap-2 p-2 rounded-lg border transition-colors ${
              formData.can_chat
                ? 'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark'
                : 'bg-muted border-border text-muted-foreground'
            }`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm">Chat</span>
          </button>
          <button
            type="button"
            onClick={() => updateField('can_theater', !formData.can_theater)}
            aria-pressed={formData.can_theater}
            className={`flex min-h-11 items-center justify-center gap-2 p-2 rounded-lg border transition-colors ${
              formData.can_theater
                ? 'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark'
                : 'bg-muted border-border text-muted-foreground'
            }`}
          >
            <Film className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm">Theater</span>
          </button>
        </div>
      </div>

      {/* Allowed Days */}
      <div className="mb-4">
        <p id={`${idPrefix}-days`} className="block text-sm font-medium text-foreground mb-2">
          <Calendar className="h-4 w-4 inline mr-1" aria-hidden="true" />
          Allowed days
        </p>
        <div className="flex flex-wrap gap-1" role="group" aria-labelledby={`${idPrefix}-days`}>
          {DAYS_OF_WEEK.map((day) => (
            <button
              key={day.value}
              type="button"
              onClick={() => toggleDay(day.value)}
              aria-pressed={formData.allowed_days.includes(day.value)}
              className={`min-h-11 min-w-11 px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                formData.allowed_days.includes(day.value)
                  ? 'bg-cg-sage-subtle border-cg-sage/30 text-cg-sage-dark'
                  : 'bg-muted border-border text-muted-foreground'
              }`}
            >
              {day.label}
            </button>
          ))}
        </div>
      </div>

      {/* Time Restrictions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        <div>
          <label htmlFor={`${idPrefix}-start`} className="block text-sm font-medium text-foreground mb-1">
            Start time
          </label>
          <input
            id={`${idPrefix}-start`}
            type="time"
            value={formData.allowed_start_time}
            onChange={(e) => updateField('allowed_start_time', e.target.value)}
            className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-end`} className="block text-sm font-medium text-foreground mb-1">
            End time
          </label>
          <input
            id={`${idPrefix}-end`}
            type="time"
            value={formData.allowed_end_time}
            onChange={(e) => updateField('allowed_end_time', e.target.value)}
            className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-duration`} className="block text-sm font-medium text-foreground mb-1">
            Longest call (minutes)
          </label>
          <input
            id={`${idPrefix}-duration`}
            type="number"
            min="5"
            max="180"
            step="5"
            value={formData.max_call_duration_minutes}
            onChange={(e) => updateField('max_call_duration_minutes', parseInt(e.target.value) || 60)}
            className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent text-sm"
          />
        </div>
      </div>

      {/* Supervision Option */}
      <div className="flex items-center justify-between p-3 bg-cg-amber-subtle rounded-lg border border-cg-amber/30">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-cg-amber" aria-hidden="true" />
          <div>
            <p id={`${idPrefix}-parent`} className="text-sm font-medium text-foreground">Require a parent on the call</p>
            <p id={`${idPrefix}-parent-hint`} className="text-sm text-muted-foreground">
              A parent must be on the call with the child
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={formData.require_parent_present}
          aria-labelledby={`${idPrefix}-parent`}
          aria-describedby={`${idPrefix}-parent-hint`}
          onClick={() => updateField('require_parent_present', !formData.require_parent_present)}
          className={`relative flex-shrink-0 w-12 h-6 rounded-full transition-colors before:absolute before:-inset-2.5 before:content-[''] ${
            formData.require_parent_present ? 'bg-cg-amber' : 'bg-muted-foreground/30'
          }`}
        >
          <span
            className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform ${
              formData.require_parent_present ? 'translate-x-7' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  );
}
