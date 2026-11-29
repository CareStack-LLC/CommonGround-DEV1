import { FileWarning, Info } from 'lucide-react';

/** Plain statement of what supervision is and isn't (PRODUCT.md: honest about limits). */
export function SupervisionLimitsNote({ className = '' }: { className?: string }) {
  return (
    <aside
      aria-label="What supervision can and can't do"
      className={`flex items-start gap-3 rounded-2xl border border-border bg-cg-slate-subtle p-4 text-foreground ${className}`}
    >
      <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-slate" aria-hidden="true" />
      <div className="space-y-1 text-base">
        <p className="font-semibold">Supervision runs on this device&apos;s connection; it is not a human supervisor.</p>
        <p className="text-muted-foreground">
          CommonGround checks what the supervised parent&apos;s own device sends. If that device stops
          sending audio, the visit pauses and then ends, and the gap is listed in the report.
        </p>
      </div>
    </aside>
  );
}

/**
 * Consent and disclosure text shown with the rules. PLACEHOLDER copy: it has
 * not been reviewed by counsel and must be replaced before general release.
 */
export function SupervisionConsentDisclosure({ className = '' }: { className?: string }) {
  return (
    <section
      aria-labelledby="supervision-consent-heading"
      className={`rounded-2xl border-2 border-dashed border-cg-amber bg-cg-amber-subtle p-4 sm:p-5 text-foreground ${className}`}
    >
      <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-sm font-semibold text-cg-amber-dark">
        <FileWarning className="h-4 w-4" aria-hidden="true" />
        Legal review pending: placeholder text
      </p>
      <h3 id="supervision-consent-heading" className="text-lg font-semibold">
        Consent and disclosure
      </h3>
      <div className="mt-2 space-y-2 text-base">
        <p>
          During a supervised visit, CommonGround listens to the supervised parent&apos;s microphone,
          turns it into text, and checks it against the visit rules. It does not record the child&apos;s
          side of the call for checking.
        </p>
        <p>
          A first broken rule sends the supervised parent a private reminder. A second pauses the
          visit. A third, or anything threatening, ends it. The other parent receives a report after
          every visit, and the report can be exported for court.
        </p>
        <p>
          Rules the parents agreed to take effect only when both parents approve them. Court-ordered
          rules can only change by court order.
        </p>
      </div>
    </section>
  );
}
