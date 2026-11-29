'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { trackNewsletterSignup } from '@/lib/analytics';

interface NewsletterFormProps {
  source?: string;
  className?: string;
}

export function NewsletterForm({ source, className = '' }: NewsletterFormProps) {
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState('');

  // Use explicit source prop, or derive from current page path
  const resolvedSource = source || `newsletter_${pathname?.replace(/\//g, '_').replace(/^_/, '') || 'footer'}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setIsSubmitting(true);
    setError('');

    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const res = await fetch(`${API_URL}/api/v1/marketing/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source: resolvedSource }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Failed to subscribe');
      }

      setIsSubmitted(true);
      trackNewsletterSignup(resolvedSource);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className={`text-center ${className}`}>
        <p className="text-cg-sage font-medium">Thanks for subscribing!</p>
        <p className="text-sm text-muted-foreground mt-1">Check your inbox for confirmation.</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <form className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto" onSubmit={handleSubmit}>
        <input autoComplete="email" aria-label="Email address"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Enter your email"
          required
          className="flex-1 px-4 py-3 rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent"
        />
        <button
          type="submit"
          disabled={isSubmitting}
          className="bg-cg-sage text-white font-medium px-6 py-3 rounded-lg transition-all duration-200 hover:bg-cg-sage-light hover:shadow-lg whitespace-nowrap disabled:opacity-50"
        >
          {isSubmitting ? 'Subscribing...' : 'Subscribe'}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-cg-error mt-2 text-center">{error}</p>
      )}
    </div>
  );
}
