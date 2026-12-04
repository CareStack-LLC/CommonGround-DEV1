'use client';

import Link from 'next/link';
import type { ConsentNotice } from './consent-api';

/**
 * The KidSpace direct notice to parents. The wording comes from the server
 * (versioned and stored with each consent), so what a parent reads here is
 * exactly what is recorded.
 */
export function ConsentNoticeView({ notice }: { notice: ConsentNotice }) {
  return (
    <div className="space-y-4 text-sm text-foreground">
      {notice.sections.map((section) => (
        <section key={section.id} aria-labelledby={`consent-notice-${section.id}`}>
          <h3 id={`consent-notice-${section.id}`} className="font-semibold text-foreground mb-1">
            {section.title}
          </h3>
          {section.body?.map((para, i) => (
            <p key={i} className="text-muted-foreground mb-1">{para}</p>
          ))}
          {section.items && section.items.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              {section.items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          )}
        </section>
      ))}
      <p className="text-muted-foreground">
        Read how long we keep each kind of information in our{' '}
        <Link href={notice.retention_policy_url} className="font-medium text-cg-sage-dark underline" target="_blank">
          privacy policy
        </Link>
        {' '}and our full{' '}
        <Link href="/legal/children" className="font-medium text-cg-sage-dark underline" target="_blank">
          children&apos;s privacy notice
        </Link>
        . Notice version {notice.version}.
      </p>
    </div>
  );
}
