'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Receipt } from 'lucide-react';
import { clearfundAPI, LedgerEntry } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { buttonVariants } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { ReportedPaymentStatus, countsAsPaid } from '@/components/clearfund/reported-payment-status';

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

/**
 * Full ClearFund ledger for one family file (/payments/ledger?case_id=…).
 * Without this route the "View full ledger" link fell through to /payments/[id] and showed "not found".
 */
function LedgerContent() {
  const caseId = useSearchParams().get('case_id');
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { user } = useAuth();

  useEffect(() => {
    if (!caseId) return;
    let alive = true;
    clearfundAPI
      .getLedger(caseId, 1, 100)
      .then((res) => {
        if (alive) setEntries(res.items);
      })
      .catch(() => {
        if (alive) setError("We couldn't load the ledger. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, [caseId, reloadKey]);

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />
      <header className="bg-card border-b border-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
          <Link
            href="/payments"
            className="inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground mb-2 transition-smooth"
          >
            <ArrowLeft className="h-4 w-4 mr-1" aria-hidden="true" />
            Back to ClearFund
          </Link>
          <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Transaction ledger
          </h1>
          <p className="text-muted-foreground mt-1">Every payment and expense for this family file.</p>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
        {!caseId ? (
          <div className="bg-card rounded-2xl border border-border p-8 text-center">
            <p className="text-foreground font-medium mb-4">Open the ledger from ClearFund so we know which family file to show.</p>
            <Link href="/payments" className={buttonVariants()}>Go to ClearFund</Link>
          </div>
        ) : error ? (
          <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark">{error}</p>
          </div>
        ) : entries === null ? (
          <p role="status" className="text-center text-muted-foreground py-12">Loading the ledger…</p>
        ) : entries.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-8 text-center">
            <Receipt className="h-10 w-10 text-muted-foreground mx-auto mb-3" aria-hidden="true" />
            <p className="text-foreground font-medium">No transactions yet</p>
            <p className="text-sm text-muted-foreground mt-1 mb-4">
              When you or the other parent pay a shared expense, it shows up here.
            </p>
            <Link href="/payments/new" className={buttonVariants()}>Add an expense</Link>
          </div>
        ) : (
          <ul className="bg-card rounded-2xl border border-border divide-y divide-border">
            {entries.map((entry) => {
              const incoming = entry.entry_type === 'funding' || entry.entry_type === 'payment';
              const counted = countsAsPaid(entry);
              return (
                <li key={entry.id} className="flex items-center gap-3 p-4">
                  <span aria-hidden="true" className="p-2 rounded-full bg-cg-sage-subtle">
                    {incoming ? (
                      <ArrowDownLeft className="h-4 w-4 text-cg-sage-dark" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4 text-cg-sage" />
                    )}
                  </span>
                  <div className="flex-1 min-w-0">
                    {entry.obligation_id ? (
                      <Link href={`/payments/${entry.obligation_id}`} className="font-medium text-foreground hover:underline">
                        {entry.description}
                      </Link>
                    ) : (
                      <p className="font-medium text-foreground">{entry.description}</p>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {new Date(entry.effective_date).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </p>
                    {user && (
                      <ReportedPaymentStatus
                        entry={entry}
                        currentUserId={user.id}
                        onChanged={() => setReloadKey((k) => k + 1)}
                      />
                    )}
                  </div>
                  <div className="text-right">
                    <p className={`font-semibold font-mono ${!counted ? 'text-muted-foreground line-through' : incoming ? 'text-cg-sage-dark' : 'text-foreground'}`}>
                      {incoming ? '+' : ''}
                      {formatCurrency(entry.amount)}
                    </p>
                    <p className="text-sm text-muted-foreground">Balance: {formatCurrency(entry.running_balance)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}

export default function LedgerPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={<p role="status" className="text-center text-muted-foreground py-12">Loading the ledger…</p>}>
        <LedgerContent />
      </Suspense>
    </ProtectedRoute>
  );
}
