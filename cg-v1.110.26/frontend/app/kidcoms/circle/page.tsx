'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Users,
  Plus,
  Check,
  X,
  Loader2,
  ChevronLeft,
  Mail,
  Phone,
  Edit,
  Trash2,
  Send,
  MessageSquare,
  CheckCircle,
  Clock,
  AlertCircle,
} from 'lucide-react';
import {
  circleAPI,
  circleParentMessagesAPI,
  familyFilesAPI,
  CircleContact,
  CircleContactCreate,
  CircleParentThreadSummary,
  RelationshipChoice,
} from '@/lib/api';
import { Button } from '@/components/ui/button';

interface Child {
  id: string;
  first_name: string;
  preferred_name?: string;
}

function CircleManagementContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileId = searchParams.get('case');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [relationshipChoices, setRelationshipChoices] = useState<RelationshipChoice[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingContact, setEditingContact] = useState<CircleContact | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [approvingContactId, setApprovingContactId] = useState<string | null>(null);
  const [threadSummaries, setThreadSummaries] = useState<
    Record<string, CircleParentThreadSummary>
  >({});

  // Form state
  const [formData, setFormData] = useState<CircleContactCreate>({
    family_file_id: familyFileId || '',
    contact_name: '',
    contact_email: '',
    contact_phone: '',
    relationship_type: 'other',
    notes: '',
  });

  useEffect(() => {
    if (familyFileId) {
      loadData();
    }
  }, [familyFileId]);

  async function loadData() {
    try {
      setIsLoading(true);
      setError(null);

      const [contactsData, familyData, choices] = await Promise.all([
        circleAPI.list(familyFileId!, { includeInactive: true }),
        familyFilesAPI.get(familyFileId!),
        circleAPI.getRelationshipChoices(),
      ]);

      setContacts(contactsData.items);
      setChildren(familyData.children || []);
      setRelationshipChoices(choices);

      // Load parent↔contact thread summaries for unread badges. Failures
      // here shouldn't block the circle UI.
      try {
        const threads = await circleParentMessagesAPI.listThreads();
        const map: Record<string, CircleParentThreadSummary> = {};
        for (const t of threads.items) {
          map[t.circle_contact_id] = t;
        }
        setThreadSummaries(map);
      } catch {
        // Non-fatal.
      }
    } catch (err) {
      console.error('Error loading circle data:', err);
      setError("We couldn't load your Circle contacts. Refresh the page to try again.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.contact_name.trim()) return;

    try {
      setIsSubmitting(true);

      if (editingContact) {
        // Update existing contact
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
        // Create new contact
        const newContact = await circleAPI.create({
          ...formData,
          family_file_id: familyFileId!,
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
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't update this approval. Try again."
      );
    } finally {
      setApprovingContactId(null);
    }
  }

  async function handleDelete(contactId: string) {
    if (!confirm('Remove this contact from the Circle? They will no longer be able to call your child.')) return;

    try {
      await circleAPI.delete(contactId);
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
    } catch (err) {
      console.error('Error deleting contact:', err);
      setError("We couldn't remove this contact. Try again.");
    }
  }

  async function handleSendInvite(contactId: string) {
    try {
      const result = await circleAPI.sendInvite(contactId, { sendEmail: true });
      if (result.success) {
        alert('Invite sent.');
      } else {
        alert(result.message);
      }
    } catch (err) {
      console.error('Error sending invite:', err);
      setError("We couldn't send the invite. Check the email address and try again.");
    }
  }

  function startEdit(contact: CircleContact) {
    setEditingContact(contact);
    setFormData({
      family_file_id: familyFileId!,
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
      family_file_id: familyFileId!,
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
      return { icon: Clock, color: 'text-cg-amber-dark', text: 'Waiting for approval' };
    }
    return { icon: AlertCircle, color: 'text-muted-foreground', text: 'Not approved yet' };
  }

  if (!familyFileId) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="text-center p-8 max-w-md">
          <Users className="h-16 w-16 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
          <p className="text-foreground font-medium mb-2">No family file selected</p>
          <p className="text-muted-foreground">Open KidSpace from a family file to manage its Circle.</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-screen bg-background" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
        <p className="text-muted-foreground">Loading your Circle…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-card border-b border-border">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center space-x-4">
              <button
                type="button"
                aria-label="Back to KidSpace"
                onClick={() => router.push(`/kidcoms?case=${familyFileId}`)}
                className="h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-xl font-bold text-foreground">Circle</h1>
                <p className="text-sm text-muted-foreground">
                  Manage approved contacts for video calls
                </p>
              </div>
            </div>
            <Button type="button" onClick={() => setShowAddForm(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add contact</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6">
        {error && (
          <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/30 rounded-lg text-cg-error-dark">
            {error}
          </div>
        )}

        {/* Add/Edit Form */}
        {showAddForm && (
          <div className="mb-6 bg-card rounded-xl border border-border p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4">
              {editingContact ? 'Edit contact' : 'Add a new contact'}
            </h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="circle-contact-name" className="block text-sm font-medium text-foreground mb-1">
                    Name (required)
                  </label>
                  <input
                    id="circle-contact-name"
                    autoComplete="name"
                    type="text"
                    value={formData.contact_name}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, contact_name: e.target.value }))
                    }
                    className="h-11 w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)] focus:border-transparent"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="circle-contact-relationship" className="block text-sm font-medium text-foreground mb-1">
                    Relationship
                  </label>
                  <select
                    id="circle-contact-relationship"
                    value={formData.relationship_type}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, relationship_type: e.target.value }))
                    }
                    className="h-11 w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)] focus:border-transparent"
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
                  <input autoComplete="email"
                    id="circle-contact-email"
                    type="email"
                    value={formData.contact_email}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, contact_email: e.target.value }))
                    }
                    className="h-11 w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)] focus:border-transparent"
                  />
                </div>
                <div>
                  <label htmlFor="circle-contact-phone" className="block text-sm font-medium text-foreground mb-1">
                    Phone
                  </label>
                  <input autoComplete="tel"
                    id="circle-contact-phone"
                    type="tel"
                    value={formData.contact_phone}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, contact_phone: e.target.value }))
                    }
                    className="h-11 w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)] focus:border-transparent"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="circle-contact-notes" className="block text-sm font-medium text-foreground mb-1">
                  Notes
                </label>
                <textarea
                  id="circle-contact-notes"
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  rows={2}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)] focus:border-transparent"
                />
              </div>
              <div className="flex justify-end space-x-3">
                <Button type="button" variant="ghost" onClick={resetForm}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      Saving…
                    </>
                  ) : editingContact ? (
                    'Save changes'
                  ) : (
                    'Add contact'
                  )}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Contacts List */}
        {contacts.length === 0 ? (
          <div className="bg-card rounded-xl border border-border p-8 text-center">
            <Users className="h-16 w-16 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
            <h3 className="text-lg font-medium text-foreground mb-2">No contacts yet</h3>
            <p className="text-muted-foreground mb-4">
              Trusted adults you add, like grandparents, aunts, uncles, or family friends, show up here.
            </p>
            <Button type="button" onClick={() => setShowAddForm(true)}>
              Add your first contact
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {contacts.map((contact) => {
              const status = getApprovalStatus(contact);
              const StatusIcon = status.icon;

              return (
                <div
                  key={contact.id}
                  className={`bg-card rounded-xl border border-border p-4 ${
                    !contact.is_active ? 'opacity-50' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start space-x-4 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-full bg-cg-sage-subtle flex items-center justify-center text-cg-sage-dark font-semibold text-lg flex-shrink-0" aria-hidden="true">
                        {contact.contact_name[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <h3 className="font-semibold text-foreground">
                            {contact.contact_name}
                          </h3>
                          <span className={`flex items-center space-x-1 text-sm ${status.color}`}>
                            <StatusIcon className="h-4 w-4" aria-hidden="true" />
                            <span>{status.text}</span>
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground capitalize">
                          {contact.relationship_type.replace('_', ' ')}
                        </p>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 mt-2 text-sm text-muted-foreground">
                          {contact.contact_email && (
                            <span className="flex items-center space-x-1 min-w-0">
                              <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                              <span className="truncate">{contact.contact_email}</span>
                            </span>
                          )}
                          {contact.contact_phone && (
                            <span className="flex items-center space-x-1 min-w-0">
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
                      {/* Approval Buttons */}
                      {!contact.is_fully_approved && (
                        <button
                          type="button"
                          onClick={() => handleApprove(contact.id, true)}
                          disabled={approvingContactId === contact.id}
                          className="h-11 w-11 inline-flex items-center justify-center text-cg-sage-dark hover:bg-cg-sage-subtle rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          aria-label={`Approve ${contact.contact_name}`}
                          title="Approve"
                        >
                          {approvingContactId === contact.id ? (
                            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Check className="h-5 w-5" aria-hidden="true" />
                          )}
                        </button>
                      )}

                      {/* Send Invite */}
                      {!contact.is_verified && contact.contact_email && (
                        <button
                          type="button"
                          aria-label={`Send verification invite to ${contact.contact_name}`}
                          onClick={() => handleSendInvite(contact.id)}
                          className="h-11 w-11 inline-flex items-center justify-center text-cg-slate hover:bg-cg-slate-subtle rounded-lg"
                          title="Send verification invite"
                        >
                          <Send className="h-5 w-5" aria-hidden="true" />
                        </button>
                      )}

                      {/* Message (parent ↔ contact coordination thread) */}
                      <button
                        type="button"
                        onClick={() => router.push(`/my-circle/${contact.id}/chat`)}
                        disabled={!contact.is_active || !contact.is_verified}
                        aria-label={
                          threadSummaries[contact.id]?.unread_count
                            ? `Message ${contact.contact_name}, ${threadSummaries[contact.id].unread_count} unread`
                            : `Message ${contact.contact_name}`
                        }
                        className="relative h-11 w-11 inline-flex items-center justify-center text-[var(--portal-primary)] hover:bg-[var(--portal-primary)]/10 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                        title={
                          !contact.is_active
                            ? 'Contact no longer active'
                            : !contact.is_verified
                            ? 'Waiting for contact to verify'
                            : 'Message contact'
                        }
                      >
                        <MessageSquare className="h-5 w-5" aria-hidden="true" />
                        {threadSummaries[contact.id]?.unread_count ? (
                          <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--portal-primary)] text-white text-xs font-semibold flex items-center justify-center" aria-hidden="true">
                            {threadSummaries[contact.id].unread_count}
                          </span>
                        ) : null}
                      </button>

                      {/* Edit */}
                      <button
                        type="button"
                        aria-label={`Edit ${contact.contact_name}`}
                        onClick={() => startEdit(contact)}
                        className="h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:bg-muted rounded-lg"
                        title="Edit"
                      >
                        <Edit className="h-5 w-5" aria-hidden="true" />
                      </button>

                      {/* Delete */}
                      <button
                        type="button"
                        aria-label={`Remove ${contact.contact_name}`}
                        onClick={() => handleDelete(contact.id)}
                        className="h-11 w-11 inline-flex items-center justify-center text-cg-error hover:bg-cg-error-subtle rounded-lg"
                        title="Remove"
                      >
                        <Trash2 className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function CircleManagementPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
      </div>
    }>
      <CircleManagementContent />
    </Suspense>
  );
}
