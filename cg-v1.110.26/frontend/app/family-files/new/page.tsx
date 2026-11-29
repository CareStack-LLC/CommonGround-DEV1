'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { familyFilesAPI, FamilyFileCreate } from '@/lib/api';
import { errorMessage } from '@/components/schedule-v2/format';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import {
  FolderHeart,
  AlertCircle,
  ArrowLeft,
  Plus,
  Trash2,
  Baby,
  Mail,
} from 'lucide-react';

interface ChildInput {
  first_name: string;
  last_name: string;
  date_of_birth: string;
  middle_name?: string;
  gender?: string;
}

const selectClass =
  'w-full mt-1 h-11 rounded-xl border-2 border-border bg-card px-3 py-2 text-foreground font-medium focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage';

function NewFamilyFileContent() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [parentARole, setParentARole] = useState('parent_a');
  const [parentBEmail, setParentBEmail] = useState('');
  const [parentBRole, setParentBRole] = useState('parent_b');
  const [state, setState] = useState('');
  const [county, setCounty] = useState('');
  const [children, setChildren] = useState<ChildInput[]>([]);

  const addChild = () => {
    setChildren([...children, { first_name: '', last_name: '', date_of_birth: '' }]);
  };

  const updateChild = (index: number, field: keyof ChildInput, value: string) => {
    const updated = [...children];
    updated[index] = { ...updated[index], [field]: value };
    setChildren(updated);
  };

  const removeChild = (index: number) => {
    setChildren(children.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Enter a name for your Family File.');
      return;
    }

    try {
      setIsSubmitting(true);

      const data: FamilyFileCreate = {
        title: title.trim(),
        parent_a_role: parentARole,
        state: state || undefined,
        county: county || undefined,
        children: children.filter(c => c.first_name && c.last_name && c.date_of_birth),
      };

      if (parentBEmail.trim()) {
        data.parent_b_email = parentBEmail.trim();
        data.parent_b_role = parentBRole;
      }

      const result = await familyFilesAPI.create(data);
      router.push(`/family-files/${result.id}`);
    } catch (err: unknown) {
      console.error('Failed to create family file:', err);
      setError(errorMessage(err, "We couldn't create your Family File. Check your connection and try again."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const states = [
    'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
    'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
    'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
    'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
    'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC'
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go back"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-5 w-5 text-muted-foreground" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
            <FolderHeart className="h-6 w-6 text-cg-sage" />
            New Family File
          </h1>
          <p className="text-muted-foreground font-medium mt-1">
            Set up a shared space for you and the other parent
          </p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Info */}
        <div className="bg-card border-2 border-border rounded-2xl p-6">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Basic information</h2>
            <p className="text-sm text-muted-foreground font-medium mt-1">
              Give your Family File a name and set your role
            </p>
          </div>
          <div className="space-y-4">
            <div>
              <Label htmlFor="title" className="text-sm font-medium text-foreground">Family File name *</Label>
              <Input
                id="title"
                placeholder="e.g., Smith Family - Emma & Jake"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                aria-describedby="title-hint"
                className="mt-1"
              />
              <p id="title-hint" className="text-sm text-muted-foreground font-medium mt-1">
                A name you and the other parent will both recognize
              </p>
            </div>

            <div>
              <Label htmlFor="parentARole" className="text-sm font-medium text-foreground">Your role</Label>
              <select
                id="parentARole"
                className={selectClass}
                value={parentARole}
                onChange={(e) => setParentARole(e.target.value)}
              >
                <option value="mother">Mother</option>
                <option value="father">Father</option>
                <option value="parent_a">Parent A</option>
                <option value="parent_b">Parent B</option>
              </select>
            </div>
          </div>
        </div>

        {/* Other parent invitation */}
        <div className="bg-card border-2 border-border rounded-2xl p-6">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
              <Mail className="h-5 w-5 text-cg-sage" />
              Invite the other parent (optional)
            </h2>
            <p className="text-sm text-muted-foreground font-medium mt-1">
              We&apos;ll email the other parent an invitation to join this Family File
            </p>
          </div>
          <div className="space-y-4">
            <div>
              <Label htmlFor="parentBEmail" className="text-sm font-medium text-foreground">The other parent&apos;s email</Label>
              <Input autoComplete="email"
                id="parentBEmail"
                type="email"
                placeholder="name@example.com"
                value={parentBEmail}
                onChange={(e) => setParentBEmail(e.target.value)}
                className="mt-1"
              />
            </div>

            {parentBEmail && (
              <div>
                <Label htmlFor="parentBRole" className="text-sm font-medium text-foreground">The other parent&apos;s role</Label>
                <select
                  id="parentBRole"
                  className={selectClass}
                  value={parentBRole}
                  onChange={(e) => setParentBRole(e.target.value)}
                >
                  <option value="mother">Mother</option>
                  <option value="father">Father</option>
                  <option value="parent_a">Parent A</option>
                  <option value="parent_b">Parent B</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Location */}
        <div className="bg-card border-2 border-border rounded-2xl p-6">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Jurisdiction (optional)</h2>
            <p className="text-sm text-muted-foreground font-medium mt-1">
              State and county for legal context
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="state" className="text-sm font-medium text-foreground">State</Label>
              <select
                id="state"
                className={selectClass}
                value={state}
                onChange={(e) => setState(e.target.value)}
              >
                <option value="">Choose a state</option>
                {states.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="county" className="text-sm font-medium text-foreground">County</Label>
              <Input
                id="county"
                placeholder="e.g., Los Angeles"
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>
        </div>

        {/* Children */}
        <div className="bg-card border-2 border-border rounded-2xl p-6">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
              <Baby className="h-5 w-5 text-cg-sage" />
              Children (optional)
            </h2>
            <p className="text-sm text-muted-foreground font-medium mt-1">
              Add children now or later. Both parents approve each child&apos;s profile.
            </p>
          </div>
          <div className="space-y-4">
            {children.map((child, index) => (
              <div key={index} className="p-4 border-2 border-border rounded-xl bg-muted space-y-3">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-foreground">Child {index + 1}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove child ${index + 1}`}
                    onClick={() => removeChild(index)}
                    className="hover:bg-cg-error-subtle"
                  >
                    <Trash2 className="h-4 w-4 text-cg-error" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor={`child-${index}-first`} className="text-sm font-medium text-foreground">First name *</Label>
                    <Input
                      id={`child-${index}-first`}
                      placeholder="First name"
                      value={child.first_name}
                      onChange={(e) => updateChild(index, 'first_name', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={`child-${index}-last`} className="text-sm font-medium text-foreground">Last name *</Label>
                    <Input
                      id={`child-${index}-last`}
                      placeholder="Last name"
                      value={child.last_name}
                      onChange={(e) => updateChild(index, 'last_name', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={`child-${index}-dob`} className="text-sm font-medium text-foreground">Date of birth *</Label>
                    <Input
                      id={`child-${index}-dob`}
                      type="date"
                      value={child.date_of_birth}
                      onChange={(e) => updateChild(index, 'date_of_birth', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={`child-${index}-gender`} className="text-sm font-medium text-foreground">Gender</Label>
                    <select
                      id={`child-${index}-gender`}
                      className={selectClass}
                      value={child.gender || ''}
                      onChange={(e) => updateChild(index, 'gender', e.target.value)}
                    >
                      <option value="">Prefer not to say</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>
              </div>
            ))}

            <Button type="button" variant="outline" onClick={addChild}>
              <Plus className="h-4 w-4" />
              Add a child
            </Button>
          </div>
        </div>

        {/* Submit */}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating your Family File…' : 'Create Family File'}
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function NewFamilyFilePage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer background="transparent">
          <NewFamilyFileContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
