'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FlaskConical, ArrowLeft, Loader2 } from 'lucide-react';
import { adminAPI } from '@/lib/admin-api';

const FEATURES = [
  { value: 'exchange', label: 'Exchange System', desc: 'Test custody exchanges, GPS check-in, QR codes' },
  { value: 'messaging', label: 'Messaging', desc: 'Test parent messaging, ARIA interventions' },
  { value: 'agreement', label: 'Agreements', desc: 'Test SharedCare Agreement builder, approval flow' },
  { value: 'custody_tracking', label: 'Custody Tracking', desc: 'Test calendar, custody day records, MyTime' },
  { value: 'clearfund', label: 'ClearFund', desc: 'Test expense tracking, obligations, payments' },
  { value: 'professional', label: 'Professional Portal', desc: 'Seed a firm + attorney and send a case to them to test the pro portal' },
  { value: 'general', label: 'General / Full Test', desc: 'Create complete families + a firm/attorney with a case sent to them' },
];

export default function NewBugHuntPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetFeature, setTargetFeature] = useState('general');
  const [familyCount, setFamilyCount] = useState(3);
  const [testInstructions, setTestInstructions] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      setCreating(true);
      setError(null);
      const cohort = await adminAPI.createBugHunt({
        name: name.trim(),
        description: description.trim() || undefined,
        target_feature: targetFeature,
        family_count: familyCount,
        test_instructions: testInstructions.trim() || undefined,
      });
      router.push(`/superadmin/bug-hunts/${cohort.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t create. Try again.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button aria-label="Back"
          onClick={() => router.push('/superadmin/bug-hunts')}
          className="p-2 rounded-lg hover:bg-cg-slate/20 transition-colors text-cg-slate-muted"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <FlaskConical className="w-7 h-7 text-cg-sage" aria-hidden="true" />
            New Bug Hunt
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Set up a new organized testing session</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-lg p-4 text-red-400 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Name */}
        <div>
          <label className="block text-sm font-medium text-cg-slate-tint mb-1.5">Name</label>
          <input aria-label="Name"
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g., Exchange System Verification Q1"
            className="w-full px-3 py-2 bg-foreground border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm surface-dark"
            required
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-sm font-medium text-cg-slate-tint mb-1.5">Description</label>
          <textarea aria-label="Description"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="What are we testing and why?"
            rows={2}
            className="w-full px-3 py-2 bg-foreground border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none surface-dark"
          />
        </div>

        {/* Target Feature */}
        <div>
          <label className="block text-sm font-medium text-cg-slate-tint mb-1.5">Target Feature</label>
          <div className="grid grid-cols-2 gap-2">
            {FEATURES.map(f => (
              <button
                type="button"
                key={f.value}
                onClick={() => setTargetFeature(f.value)}
                className={`text-left p-3 rounded-lg border transition-all ${
                  targetFeature === f.value
                    ? 'bg-cg-sage/10 border-cg-sage/40 text-white'
                    : 'bg-foreground/50 border-cg-slate/20 text-cg-slate-muted hover:border-cg-slate/40'
                }`}
              >
                <div className="text-sm font-medium">{f.label}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{f.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Family Count */}
        <div>
          <label htmlFor="sa-bug-hunts-new-number-of-test-families" className="block text-sm font-medium text-cg-slate-tint mb-1.5">
            Number of Test Families
          </label>
          <div className="flex items-center gap-3">
            <input id="sa-bug-hunts-new-number-of-test-families"
              type="range"
              min={1}
              max={20}
              value={familyCount}
              onChange={e => setFamilyCount(Number(e.target.value))}
              className="flex-1 accent-cg-sage"
            />
            <span className="text-white font-mono text-lg w-8 text-center">{familyCount}</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Each family gets 2 parent accounts + 1-2 children with test credentials
          </p>
          <div className="mt-2 p-2.5 bg-cg-slate/10 border border-cg-slate/20 rounded-lg">
            <p className="text-xs text-cg-slate-muted">
              Families auto-rotate through agreement types and subscription tiers:
            </p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">Good Faith</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400">Co-operative</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-400">Comprehensive</span>
              <span className="text-xs text-muted-foreground self-center mx-1">&times;</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-600/30 text-zinc-400">Web Starter</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">Plus</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400">Complete</span>
            </div>
          </div>
        </div>

        {/* Test Instructions */}
        <div>
          <label className="block text-sm font-medium text-cg-slate-tint mb-1.5">
            Test Instructions <span className="text-muted-foreground font-normal">(optional)</span>
          </label>
          <textarea aria-label="Step-by-step instructions for testers"
            value={testInstructions}
            onChange={e => setTestInstructions(e.target.value)}
            placeholder="Step-by-step instructions for testers"
            rows={4}
            className="w-full px-3 py-2 bg-foreground border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none font-mono surface-dark"
          />
        </div>

        {/* Submit */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="flex items-center gap-2 px-6 py-2.5 bg-cg-sage text-white rounded-lg hover:bg-cg-sage/80 transition-colors text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Creating...
              </>
            ) : (
              <>
                <FlaskConical className="w-4 h-4" aria-hidden="true" />
                Create Bug Hunt
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => router.push('/superadmin/bug-hunts')}
            className="px-4 py-2.5 text-cg-slate-muted hover:text-white transition-colors text-sm"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
